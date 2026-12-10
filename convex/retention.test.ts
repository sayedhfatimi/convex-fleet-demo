/// <reference types="vite/client" />
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import { fleet } from "./fleet";
import { tagOf } from "./guard";
import { MAX_ROUNDS, RETENTION_MS } from "./retention";
import { type Demo, settle, setup, signUp } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

const HOUR = 3_600_000;

/** Runs retention and the work it starts until nothing changes (bounded). */
async function erase(t: Demo) {
  for (let i = 0; i < 8; i++) {
    await t.mutation(internal.retention.run, {});
    await settle(t);
  }
}

describe("the component's retention", () => {
  test("a deleted server's row and a finished sweep run are purged a day later", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { as } = await signUp(t);
    const id = await as.mutation(api.servers.create, {
      expiry: 10,
      callsHome: false,
    });
    await settle(t);
    await as.mutation(api.servers.remove, { id });
    await settle(t);
    expect((await t.run((ctx) => fleet.get(ctx, id)))?.status).toBe("deleted");
    const [run] = await t.mutation(internal.jobs.sweep, {});
    await settle(t);
    expect(run).toBeDefined();
    const report = () => t.run((ctx) => fleet.sweepReport(ctx, run as string));
    expect(await report()).not.toBeNull();

    // Under a day: both kept.
    vi.advanceTimersByTime(23 * HOUR);
    await t.mutation(internal.jobs.tick, {});
    await settle(t);
    expect(await t.run((ctx) => fleet.get(ctx, id))).not.toBeNull();
    expect(await report()).not.toBeNull();

    // Past a day: both gone.
    vi.advanceTimersByTime(2 * HOUR);
    await t.mutation(internal.jobs.tick, {});
    await settle(t);
    expect(await t.run((ctx) => fleet.get(ctx, id))).toBeNull();
    expect(await report()).toBeNull();
  });
});

describe("retention", () => {
  test("a 25-hour-old person is erased with their servers, IPs, planted resources, activity and sessions", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id, as } = await signUp(t);
    const ip = await as.mutation(api.ips.create, {});
    await settle(t);
    const server = await as.mutation(api.servers.create, {
      expiry: 10,
      callsHome: false,
      reservedIp: ip,
    });
    await as.mutation(api.plant.leak, {});
    await as.mutation(api.switches.set, { loseNext: false });
    await settle(t);
    expect((await as.query(api.activity.mine, {})).length).toBeGreaterThan(0);
    vi.advanceTimersByTime(25 * HOUR);
    await erase(t);
    expect((await t.run((ctx) => fleet.get(ctx, server)))?.status).toBe(
      "deleted",
    );
    expect((await t.run((ctx) => fleet.get(ctx, ip)))?.status).toBe("deleted");
    expect(fake.resources("server")).toHaveLength(0);
    expect(fake.resources("reservedIp")).toHaveLength(0);
    const left = await t.run(async (ctx) => ({
      users: await ctx.db.query("users").collect(),
      activity: await ctx.db.query("activity").collect(),
      fake: await ctx.db.query("fakeResources").collect(),
      switches: await ctx.db.query("fakeSwitches").collect(),
    }));
    expect(left).toEqual({ users: [], activity: [], fake: [], switches: [] });
    const sessions = await t.run((ctx) =>
      ctx.runQuery(components.auth.public.listSessions, { userId: id }),
    );
    expect(sessions).toEqual([]);
    // Servers before IPs: Hetzner refuses to delete a Primary IP still
    // assigned to a running server.
    const deletes = fake.calls
      .map((c) => c.method)
      .filter((m) => m === "servers.delete" || m === "reservedIps.delete");
    expect(deletes).toEqual(["servers.delete", "reservedIps.delete"]);
    const meta = await t.run((ctx) => ctx.db.query("fakeMeta").first());
    expect(meta?.live).toBe(0);
    const username = await t.run((ctx) =>
      ctx.runQuery(components.authUsername.public.getUsername, {
        userId: id,
      }),
    );
    expect(username).toBeNull();
    const writes = await t.run((ctx) =>
      ctx.runQuery(components.rateLimiter.lib.getValue, {
        name: "createsPerPerson",
        key: id,
        config: {
          kind: "fixed window",
          rate: 30,
          period: 86_400_000,
          start: 0,
        },
      }),
    );
    expect(writes.value).toBe(30);
    expect(tagOf(id)).toMatch(/^[a-z0-9]{6}$/);
  });

  test("a 23-hour-old person is untouched", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { as } = await signUp(t);
    const server = await as.mutation(api.servers.create, {
      expiry: 10,
      callsHome: false,
    });
    await settle(t);
    vi.advanceTimersByTime(RETENTION_MS - HOUR);
    await erase(t);
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(
      1,
    );
    expect((await t.run((ctx) => fleet.get(ctx, server)))?.status).toBe(
      "created",
    );
  });

  test("a run stops at MAX_ROUNDS", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(5000);
      await signUp(t);
    }
    vi.advanceTimersByTime(25 * HOUR);
    const pending = async () =>
      (
        await t.run((ctx) =>
          ctx.db.system.query("_scheduled_functions").collect(),
        )
      ).filter(
        (s) => s.name.includes("retention") && s.state.kind === "pending",
      );
    // At the cap: nothing is done, nothing is scheduled.
    await t.mutation(internal.retention.run, { round: MAX_ROUNDS });
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(
      3,
    );
    expect(await pending()).toHaveLength(0);
    // One round below: one person erased, the next round scheduled at the cap.
    await t.mutation(internal.retention.run, { round: MAX_ROUNDS - 1 });
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(
      2,
    );
    const next = await pending();
    expect(next).toHaveLength(1);
    expect((next[0]?.args[0] as { round?: number } | undefined)?.round).toBe(
      MAX_ROUNDS,
    );
  });
});
