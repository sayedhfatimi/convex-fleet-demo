/// <reference types="vite/client" />
import {
  createFakeAdapter,
  registerAdapter,
} from "@sayedhfatimi/convex-fleet/test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import { rateLimiter } from "./limits";
import { type Demo, drain, setup, signUp } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

const DAY = 86_400_000;

const value = (t: Demo, name: string, rate: number) =>
  t.run((ctx) =>
    ctx.runQuery(components.rateLimiter.lib.getValue, {
      name,
      config: { kind: "fixed window", rate, period: DAY, start: 0 },
    }),
  );

describe("the catalog view", () => {
  test("the catalog is readable signed out and returns no quotas", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const vultr = createFakeAdapter({ provider: "vultr" });
    vultr.setQuota("servers", 10);
    registerAdapter("vultr", vultr);
    registerAdapter("linode", createFakeAdapter({ provider: "linode" }));
    await t.mutation(internal.jobs.syncCatalog, {});
    await drain(t);
    const providers = await t.query(api.catalogView.providers, {});
    expect(
      providers.find((p) => p.provider === "vultr")?.types,
    ).toBeGreaterThan(0);
    // Hetzner, DigitalOcean and AWS have no token here: listed, empty, and why.
    expect(providers.find((p) => p.provider === "aws")).toMatchObject({
      types: 0,
      configured: false,
    });
    const types = await t.query(api.catalogView.types, { provider: "vultr" });
    expect(types.types.length).toBeGreaterThan(0);
    expect(JSON.stringify({ providers, types })).not.toMatch(
      /quota|limit|headroom/i,
    );
  });
});

describe("limits", () => {
  test("the writes limit refuses the 11th rapid write", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { as } = await signUp(t);
    for (let i = 0; i < 10; i++) {
      await as.mutation(api.switches.set, { loseNext: i % 2 === 0 });
    }
    await expect(
      as.mutation(api.switches.set, { loseNext: true }),
    ).rejects.toMatchObject({
      data: { code: "TOO_FAST" },
    });
  });

  test("a refused create spends no createsDaily", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { id, as } = await signUp(t);
    await t.run((ctx) =>
      rateLimiter.limit(ctx, "createsPerPerson", { key: id, count: 30 }),
    );
    const before = await value(t, "createsDaily", 3000);
    await expect(
      as.mutation(api.servers.create, { expiry: 5, callsHome: false }),
    ).rejects.toMatchObject({ data: { code: "YOUR_DAILY_LIMIT" } });
    await expect(as.mutation(api.ips.create, {})).rejects.toMatchObject({
      data: { code: "YOUR_DAILY_LIMIT" },
    });
    expect((await value(t, "createsDaily", 3000)).value).toBe(before.value);
  });

  test("plantsDaily recovers at 00:00 UTC", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T23:59:00Z"));
    const { t } = setup();
    const { as } = await signUp(t);
    await t.run((ctx) =>
      rateLimiter.limit(ctx, "plantsDaily", { count: 1000 }),
    );
    await expect(as.mutation(api.plant.unlabelled, {})).rejects.toMatchObject({
      data: { code: "DAILY_LIMIT" },
    });
    vi.setSystemTime(new Date("2026-12-11T00:00:01Z"));
    await as.mutation(api.plant.unlabelled, {});
  });
});

describe("the real accounts stay out of visitors' reach", () => {
  const sources = import.meta.glob<string>("./**/*.ts", {
    query: "?raw",
    import: "default",
    eager: true,
  });
  /** Where a call on catalogFleet other than a catalog read may appear. */
  const ALLOWED: Record<string, string[]> = {
    // The hourly cron's wrapper, internal.
    "./jobs.ts": ["syncCatalog"],
  };

  test("no module calls catalogFleet except to read the catalog", () => {
    let seen = 0;
    for (const [path, source] of Object.entries(sources)) {
      if (/\.test\.ts$|test\.setup\.ts$|_generated\//.test(path)) continue;
      for (const m of source.matchAll(/catalogFleet\s*\.\s*(\w+)/g)) {
        seen++;
        const method = m[1] as string;
        // Reads: the synced catalog tables, and the declarations themselves.
        if (method === "catalog" || method === "options") continue;
        expect(
          ALLOWED[path] ?? [],
          `${path} calls catalogFleet.${method}`,
        ).toContain(method);
      }
    }
    // Sanity: the scan sees the reads and the cron's sync.
    expect(seen).toBeGreaterThanOrEqual(3);
  });

  test("jobs.ts, which syncs the real catalog, exports no public function", async () => {
    const jobs = (await import("./jobs")) as Record<
      string,
      { isPublic?: boolean }
    >;
    for (const [name, fn] of Object.entries(jobs)) {
      expect(fn?.isPublic, `jobs.${name}`).not.toBe(true);
    }
  });
});
