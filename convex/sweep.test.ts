/// <reference types="vite/client" />
import type { FakeAdapter } from "@sayedhfatimi/convex-fleet/test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { tagOf } from "./guard";
import { rateLimiter } from "./limits";
import { type Demo, settle, setup, signUp } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

const LABEL_FLEET = "convex-fleet/fleet";
const LABEL_TOKEN = "convex-fleet/token";

/**
 * A server put straight into the shipped fake (no row), and the simulated
 * Hetzner's record of it for the person, as `plant` would make: tests can't
 * reach the simulated Hetzner through the real adapter, so the two halves
 * are staged together, joined by the provider id.
 */
async function staged(
  t: Demo,
  fake: FakeAdapter,
  person: Id<"users">,
  planted: "leak" | "foreign" | "unlabelled" | "existing",
  fleetId = "demotest",
) {
  const labels: Record<string, string> =
    planted === "leak" || planted === "foreign"
      ? {
          [LABEL_FLEET]: planted === "leak" ? fleetId : "otherfleet",
          [LABEL_TOKEN]:
            "abcdefghijklmnop".slice(0, 12) +
            Math.random().toString(36).slice(2, 6).padEnd(4, "x"),
        }
      : {};
  const name = `${tagOf(person)}-${planted}`;
  const made = fake.seed("server", {
    name,
    location: "fsn1",
    serverType: "cpx22",
    state: "running",
    labels,
    carrier:
      LABEL_FLEET in labels
        ? {
            fleetId: labels[LABEL_FLEET] as string,
            token: labels[LABEL_TOKEN] as string,
          }
        : null,
    createdAt: Date.now(),
  });
  await t.run((ctx) =>
    ctx.db.insert("fakeResources", {
      account: "sim-a",
      kind: "server",
      providerId: 1000 + Math.floor(Math.random() * 1e6),
      providerKey: made.providerId,
      name,
      labels,
      state: "running",
      createdAt: Date.now(),
      visitorTag: tagOf(person),
      planted,
    }),
  );
  return made.providerId;
}

async function sweepPastGrace(t: Demo) {
  vi.advanceTimersByTime(2 * 60_000);
  await t.mutation(internal.jobs.sweep, {});
  await settle(t);
  vi.advanceTimersByTime(2 * 60_000);
  await t.mutation(internal.jobs.sweep, {});
  await settle(t);
}

describe("the sweep", () => {
  test("a planted leak older than grace is deleted by the sweep", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id } = await signUp(t);
    const leak = await staged(t, fake, id, "leak");
    await sweepPastGrace(t);
    expect(fake.resources("server").map((s) => s.providerId)).not.toContain(
      leak,
    );
  });

  test("a foreign and an unlabelled server are reported and kept", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id, as } = await signUp(t);
    const foreign = await staged(t, fake, id, "foreign");
    const unlabelled = await staged(t, fake, id, "unlabelled");
    await sweepPastGrace(t);
    const left = fake.resources("server").map((s) => s.providerId);
    expect(left).toEqual(expect.arrayContaining([foreign, unlabelled]));
    const findings = await as.query(api.sweep.findings, {});
    const by = (p: string) => findings.find((f) => f.providerId === p);
    expect(by(foreign)).toMatchObject({ action: "reported" });
    expect(by(foreign)?.reason).toMatch(/^otherFleet/);
    expect(by(unlabelled)).toMatchObject({ action: "reported" });
    expect(by(unlabelled)?.reason).toMatch(/^unlabelled/);
  });

  test("a live row's server is never swept", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { as } = await signUp(t);
    const id = await as.mutation(api.servers.create, {
      expiry: 10,
      callsHome: false,
    });
    await settle(t);
    await sweepPastGrace(t);
    expect(fake.resources("server")).toHaveLength(1);
    const mine = await as.query(api.servers.mine, {});
    expect(mine[0]?.id).toBe(id);
    expect(mine[0]?.attempts[0]?.status).toBe("created");
  });

  test("findings list only the caller's", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const leakA = await staged(t, fake, a.id, "leak");
    const leakB = await staged(t, fake, b.id, "unlabelled");
    await sweepPastGrace(t);
    const forA = (await a.as.query(api.sweep.findings, {})).map(
      (f) => f.providerId,
    );
    const forB = (await b.as.query(api.sweep.findings, {})).map(
      (f) => f.providerId,
    );
    expect(forA).toContain(leakA);
    expect(forA).not.toContain(leakB);
    expect(forB).toContain(leakB);
    expect(forB).not.toContain(leakA);
  });

  test("sweepNow refuses a second sweep within 30 seconds", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { as } = await signUp(t);
    await as.mutation(api.sweep.now, {});
    await expect(as.mutation(api.sweep.now, {})).rejects.toMatchObject({
      data: { code: "BUSY" },
    });
    vi.advanceTimersByTime(31_000);
    await as.mutation(api.sweep.now, {});
    const sweeps = await t.run((ctx) => ctx.db.query("sweeps").collect());
    expect(sweeps).toHaveLength(2);
    expect(sweeps[0]?.runIds.length).toBeGreaterThan(0);
  });
});

describe("planting", () => {
  test("each plant writes one simulated server with the caller's tag", async () => {
    const { t } = setup();
    const { id, as } = await signUp(t);
    await as.mutation(api.plant.leak, {});
    await as.mutation(api.plant.foreign, {});
    await as.mutation(api.plant.unlabelled, {});
    await as.mutation(api.plant.existing, {});
    const rows = await t.run((ctx) => ctx.db.query("fakeResources").collect());
    expect(rows.map((r) => r.planted)).toEqual([
      "leak",
      "foreign",
      "unlabelled",
      "existing",
    ]);
    for (const r of rows) {
      expect(r).toMatchObject({
        account: "sim-a",
        kind: "server",
        visitorTag: tagOf(id),
      });
    }
    expect(rows[0]?.labels[LABEL_FLEET]).toBe("demotest");
    expect(rows[0]?.labels[LABEL_TOKEN]).toMatch(/^[a-z0-9]{16}$/);
    expect(rows[1]?.labels[LABEL_FLEET]).toBe("otherfleet");
    expect(rows[2]?.labels).toEqual({});
    expect(rows[3]?.name).toMatch(new RegExp(`^${tagOf(id)}-legacy`));
    // The provider view shows them.
    expect((await as.query(api.providerView.mine, {})).length).toBe(4);
  });

  test("the 21st plant of a person's day is refused and writes nothing", async () => {
    vi.useFakeTimers();
    // Mid-day UTC: the daily window resets at 00:00 UTC, which a run near
    // midnight would otherwise cross while the test counts up.
    vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
    const { t } = setup();
    const { as } = await signUp(t);
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(5000);
      await as.mutation(api.plant.unlabelled, {});
    }
    vi.advanceTimersByTime(5000);
    await expect(as.mutation(api.plant.unlabelled, {})).rejects.toMatchObject({
      data: { code: "YOUR_DAILY_LIMIT" },
    });
    expect(
      await t.run((ctx) => ctx.db.query("fakeResources").collect()),
    ).toHaveLength(20);
  });
});

describe("adoption", () => {
  test("adopt writes a protected adopted row and labels the server in place", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id, as } = await signUp(t);
    const existing = await staged(t, fake, id, "existing");
    await as.mutation(api.adopt.existing, { providerId: existing });
    await settle(t);
    const mine = await as.query(api.servers.mine, {});
    const row = mine
      .flatMap((c) => c.attempts)
      .find((a) => a.providerId === existing);
    expect(row).toMatchObject({ adopted: true, protected: true, tenant: id });
    const server = fake
      .resources("server")
      .find((s) => s.providerId === existing);
    expect(server?.labels?.[LABEL_FLEET]).toBe("demotest");
  });

  test("delete of an adopted server throws PROTECTED until unprotect; unprotect refuses another person's row", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const existing = await staged(t, fake, a.id, "existing");
    await a.as.mutation(api.adopt.existing, { providerId: existing });
    await settle(t);
    const row = (await a.as.query(api.servers.mine, {}))
      .flatMap((c) => c.attempts)
      .find((x) => x.providerId === existing);
    const rowId = row?.id as string;
    await expect(
      a.as.mutation(api.servers.remove, { id: rowId }),
    ).rejects.toMatchObject({
      data: { code: "PROTECTED" },
    });
    await expect(
      b.as.mutation(api.adopt.unprotect, { id: rowId }),
    ).rejects.toMatchObject({
      data: { code: "NOT_YOURS" },
    });
    await a.as.mutation(api.adopt.unprotect, { id: rowId });
    await a.as.mutation(api.servers.remove, { id: rowId });
    await settle(t);
    expect(fake.resources("server").map((s) => s.providerId)).not.toContain(
      existing,
    );
  });

  test("adopting another visitor's planted server is refused", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const existing = await staged(t, fake, a.id, "existing");
    const leak = await staged(t, fake, b.id, "leak");
    await expect(
      b.as.mutation(api.adopt.existing, { providerId: existing }),
    ).rejects.toMatchObject({ data: { code: "NOT_YOURS" } });
    // Only an "existing" server, not a leak of one's own.
    await expect(
      b.as.mutation(api.adopt.existing, { providerId: leak }),
    ).rejects.toMatchObject({ data: { code: "NOT_YOURS" } });
    await expect(
      b.as.mutation(api.adopt.existing, { providerId: "nope" }),
    ).rejects.toMatchObject({ data: { code: "NOT_YOURS" } });
  });

  test("adopting past three live servers is refused", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id, as } = await signUp(t);
    for (let i = 0; i < 3; i++) {
      await as.mutation(api.servers.create, { expiry: 5, callsHome: false });
    }
    await settle(t);
    const existing = await staged(t, fake, id, "existing");
    await expect(
      as.mutation(api.adopt.existing, { providerId: existing }),
    ).rejects.toMatchObject({ data: { code: "YOUR_LIMIT" } });
  });
});

describe("the findings list", () => {
  test("a resource the sweep keeps reporting is one finding, updated", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id, as } = await signUp(t);
    const unlabelled = await staged(t, fake, id, "unlabelled");
    await sweepPastGrace(t);
    vi.advanceTimersByTime(2 * 60_000);
    await t.mutation(internal.jobs.sweep, {});
    await settle(t);
    const rows = await t.run((ctx) => ctx.db.query("activity").collect());
    expect(rows.filter((r) => r.sweep?.providerId === unlabelled)).toHaveLength(
      1,
    );
    const findings = await as.query(api.sweep.findings, {});
    expect(findings.filter((f) => f.providerId === unlabelled)).toHaveLength(1);
    expect(findings[0]?.name).toBe(`${tagOf(id)}-unlabelled`);
  });

  test("a refused plant spends no shared budget", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { id, as } = await signUp(t);
    const daily = () =>
      t.run((ctx) =>
        ctx.runQuery(components.rateLimiter.lib.getValue, {
          name: "plantsDaily",
          config: {
            kind: "fixed window",
            rate: 1000,
            period: 86_400_000,
            start: 0,
          },
        }),
      );
    await t.run((ctx) =>
      rateLimiter.limit(ctx, "plantsPerPerson", { key: id, count: 20 }),
    );
    const before = await daily();
    await expect(as.mutation(api.plant.leak, {})).rejects.toMatchObject({
      data: { code: "YOUR_DAILY_LIMIT" },
    });
    // A full simulated Hetzner: refused as BUSY, nothing spent either.
    await t.run((ctx) =>
      rateLimiter.reset(ctx, "plantsPerPerson", { key: id }),
    );
    await t.run(async (ctx) => {
      const meta = await ctx.db.query("fakeMeta").first();
      if (meta) await ctx.db.patch(meta._id, { live: 2000 });
      else await ctx.db.insert("fakeMeta", { nextId: 1, live: 2000 });
    });
    await expect(as.mutation(api.plant.leak, {})).rejects.toMatchObject({
      data: { code: "BUSY" },
    });
    expect((await daily()).value).toBe(before.value);
  });

  test("one adoption at a time, and never twice for one server", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id, as } = await signUp(t);
    const first = await staged(t, fake, id, "existing");
    const second = await staged(t, fake, id, "existing");
    await as.mutation(api.adopt.existing, { providerId: first });
    await expect(
      as.mutation(api.adopt.existing, { providerId: second }),
    ).rejects.toMatchObject({ data: { code: "BUSY" } });
    await settle(t);
    await expect(
      as.mutation(api.adopt.existing, { providerId: first }),
    ).rejects.toMatchObject({ data: { code: "ADOPTED" } });
    await as.mutation(api.adopt.existing, { providerId: second });
  });
});
