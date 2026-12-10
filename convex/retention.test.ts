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
    await t.mutation(internal.retention.run, { round: MAX_ROUNDS });
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(
      3,
    );
    await t.mutation(internal.retention.run, { round: MAX_ROUNDS - 1 });
    // One step, then no reschedule past the cap.
    const scheduled = await t.run((ctx) =>
      ctx.db.system.query("_scheduled_functions").collect(),
    );
    expect(
      scheduled.filter(
        (s) => s.name.includes("retention") && s.state.kind === "pending",
      ),
    ).toHaveLength(1);
    await t.finishInProgressScheduledFunctions();
    await t.mutation(internal.retention.run, { round: MAX_ROUNDS });
  });
});
