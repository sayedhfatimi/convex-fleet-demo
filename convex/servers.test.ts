/// <reference types="vite/client" />
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import { TYPE } from "./constants";
import { fleet } from "./fleet";
import { rateLimiter } from "./limits";
import { type Demo, settle, setup, signUp } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

const DAY = 86_400_000;

const createsDaily = (t: Demo) =>
  t.run((ctx) =>
    ctx.runQuery(components.rateLimiter.lib.getValue, {
      name: "createsDaily",
      config: { kind: "fixed window", rate: 3000, period: DAY, start: 0 },
    }),
  );

const createsPerPerson = (t: Demo, person: string) =>
  t.run((ctx) =>
    ctx.runQuery(components.rateLimiter.lib.getValue, {
      name: "createsPerPerson",
      key: person,
      config: { kind: "fixed window", rate: 30, period: DAY, start: 0 },
    }),
  );

describe("servers", () => {
  test("create in a region writes a row for the caller with expiresAt at most 10 minutes out", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { id: person, as } = await signUp(t);
    const before = Date.now();
    const id = await as.mutation(api.servers.create, {
      expiry: 10,
      callsHome: true,
    });
    await settle(t);
    const info = await t.run((ctx) => fleet.get(ctx, id));
    expect(info).toMatchObject({
      tenant: person,
      region: "europe",
      status: "created",
      location: "fsn1",
      serverType: TYPE,
    });
    expect(info?.expiresAt).toBeGreaterThan(before);
    expect(info?.expiresAt).toBeLessThanOrEqual(before + 10 * 60_000);
    const mine = await as.query(api.servers.mine, {});
    expect(mine.map((c) => c.id)).toEqual([id]);
  });

  test("a fourth live server is refused with YOUR_LIMIT and spends nothing", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { id: person, as } = await signUp(t);
    for (let i = 0; i < 3; i++) {
      await as.mutation(api.servers.create, { expiry: 5, callsHome: false });
    }
    await settle(t);
    const spent = await createsDaily(t);
    const mineSpent = await createsPerPerson(t, person);
    await expect(
      as.mutation(api.servers.create, { expiry: 5, callsHome: false }),
    ).rejects.toMatchObject({ data: { code: "YOUR_LIMIT" } });
    expect((await createsDaily(t)).value).toBe(spent.value);
    expect((await createsPerPerson(t, person)).value).toBe(mineSpent.value);
  });

  test("capacity on the first candidate fails over and get on the first id returns the second", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { as } = await signUp(t);
    fake.setStock("fsn1", TYPE, false);
    const id = await as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
    });
    await settle(t);
    const info = await t.run((ctx) => fleet.get(ctx, id));
    expect(info).toMatchObject({
      location: "nbg1",
      status: "created",
      attemptOf: id,
    });
    expect(info?.attempt).toEqual({ index: 1, of: 3 });
  });

  test("mine groups a failed attempt under its chain's first row", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { as } = await signUp(t);
    fake.setStock("fsn1", TYPE, false);
    fake.setStock("nbg1", TYPE, false);
    const id = await as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
    });
    await settle(t);
    const mine = await as.query(api.servers.mine, {});
    expect(mine).toHaveLength(1);
    expect(mine[0]?.id).toBe(id);
    expect(mine[0]?.attempts.map((a) => [a.location, a.status])).toEqual([
      ["fsn1", "failed"],
      ["nbg1", "failed"],
      ["hel1", "created"],
    ]);
    expect(mine[0]?.attempts[2]?.account).toBe("sim-b");
  });

  test("a lost answer leaves the row unknown and tick moves it to created", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { as } = await signUp(t);
    fake.loseResponse("servers.create");
    const id = await as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
    });
    await settle(t);
    expect((await t.run((ctx) => fleet.get(ctx, id)))?.status).toBe("unknown");
    vi.advanceTimersByTime(60_000);
    await t.mutation(internal.jobs.tick, {});
    await settle(t);
    expect((await t.run((ctx) => fleet.get(ctx, id)))?.status).toBe("created");
    expect(fake.resources("server")).toHaveLength(1);
  });

  test("power and delete refuse another person's server", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const id = await a.as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
    });
    await settle(t);
    await expect(
      b.as.mutation(api.servers.power, { id, action: "off" }),
    ).rejects.toMatchObject({ data: { code: "NOT_YOURS" } });
    await expect(
      b.as.mutation(api.servers.remove, { id }),
    ).rejects.toMatchObject({
      data: { code: "NOT_YOURS" },
    });
    await a.as.mutation(api.servers.power, { id, action: "off" });
    await settle(t);
    expect(fake.calls.filter((c) => c.method === "servers.power")).toHaveLength(
      1,
    );
    await a.as.mutation(api.servers.remove, { id });
    await settle(t);
    expect((await t.run((ctx) => fleet.get(ctx, id)))?.status).toBe("deleted");
  });

  test("at expiresAt the sweep deletes the server", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { as } = await signUp(t);
    const id = await as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
    });
    await settle(t);
    vi.advanceTimersByTime(5 * 60_000 + 1000);
    await t.mutation(internal.jobs.sweep, {});
    await settle(t);
    expect((await t.run((ctx) => fleet.get(ctx, id)))?.status).toBe("deleted");
    expect(fake.resources("server")).toHaveLength(0);
  });

  test("the 31st create of a person's day is refused", async () => {
    vi.useFakeTimers();
    // Mid-day UTC: the daily window resets at 00:00 UTC, which a run near
    // midnight would otherwise cross while the test counts up.
    vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
    const { t } = setup();
    const { id: person, as } = await signUp(t);
    await t.run((ctx) =>
      rateLimiter.limit(ctx, "createsPerPerson", { key: person, count: 30 }),
    );
    await expect(
      as.mutation(api.servers.create, { expiry: 5, callsHome: false }),
    ).rejects.toMatchObject({ data: { code: "YOUR_DAILY_LIMIT" } });
  });

  test("switches are the caller's own", async () => {
    const { t } = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    await a.as.mutation(api.switches.set, {
      outOfStock: ["fsn1"],
      loseNext: true,
    });
    expect(await a.as.query(api.switches.mine, {})).toEqual({
      outOfStock: ["fsn1"],
      loseNext: true,
    });
    expect(await b.as.query(api.switches.mine, {})).toEqual({
      outOfStock: [],
      loseNext: false,
    });
  });

  test("a failover create counts once: one live server, one create spent", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id: person, as } = await signUp(t);
    fake.setStock("fsn1", TYPE, false);
    fake.setStock("nbg1", TYPE, false);
    const before = await createsPerPerson(t, person);
    await as.mutation(api.servers.create, { expiry: 5, callsHome: false });
    await settle(t);
    const after = await createsPerPerson(t, person);
    expect(before.value - after.value).toBe(1);
    // Two failed attempts and one live server: two more creates still fit.
    await as.mutation(api.servers.create, { expiry: 5, callsHome: false });
    await as.mutation(api.servers.create, { expiry: 5, callsHome: false });
    await expect(
      as.mutation(api.servers.create, { expiry: 5, callsHome: false }),
    ).rejects.toMatchObject({ data: { code: "YOUR_LIMIT" } });
  });

  test("mine keeps a live server listed past a dozen finished chains", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { as } = await signUp(t);
    const live = await as.mutation(api.servers.create, {
      expiry: 10,
      callsHome: false,
    });
    await settle(t);
    for (const loc of ["fsn1", "nbg1", "hel1"]) fake.setStock(loc, TYPE, false);
    for (let i = 0; i < 13; i++) {
      vi.advanceTimersByTime(6000);
      await as.mutation(api.servers.create, { expiry: 5, callsHome: false });
      await settle(t);
    }
    const mine = await as.query(api.servers.mine, {});
    expect(mine).toHaveLength(12);
    expect(mine.map((c) => c.id)).toContain(live);
  });
});
