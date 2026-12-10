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
    // A window, not a bucket: spent just after midnight, it stays spent
    // all day (a bucket would have refilled by evening).
    await t.run((ctx) => rateLimiter.limit(ctx, "plantsDaily", { count: 999 }));
    vi.setSystemTime(new Date("2026-12-11T22:00:00Z"));
    await expect(as.mutation(api.plant.unlabelled, {})).rejects.toMatchObject({
      data: { code: "DAILY_LIMIT" },
    });
  });
});

describe("the real accounts stay out of visitors' reach", () => {
  const sources = import.meta.glob<string>("./**/*.ts", {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const own = Object.entries(sources).filter(
    ([path]) => !/\.test\.ts$|test\.setup\.ts$|_generated\//.test(path),
  );

  /**
   * Every mention of `catalogFleet` outside its declaration is a catalog
   * read (`.catalog(`), a read of its declared accounts, its import as
   * itself, or the cron wrapper's sync in jobs.ts: anything else (a
   * bracket or optional call, an alias, a destructure, a re-export) fails.
   */
  function catalogFleetMisuse(path: string, source: string): string[] {
    const bad: string[] = [];
    for (const m of source.matchAll(/\bcatalogFleet\b/g)) {
      const at = m.index ?? 0;
      const after = source.slice(at + "catalogFleet".length, at + 40);
      const line = source.slice(
        source.lastIndexOf("\n", at) + 1,
        source.indexOf("\n", at),
      );
      const ok =
        /^\.catalog\(/.test(after) ||
        /^\.options\.accounts\b/.test(after) ||
        (path === "./jobs.ts" && /^\.syncCatalog\(ctx\)/.test(after)) ||
        (path === "./catalog.ts" &&
          /^export const catalogFleet = new Fleet\(/.test(line)) ||
        (/^import \{[^}]*\bcatalogFleet\b[^}]*\} from "\.\.?\/catalog";$/.test(
          line.trim(),
        ) &&
          !/catalogFleet as\b/.test(line)) ||
        // Prose in comments names it too.
        /^\s*(\/\/|\*|\/\*\*)/.test(line);
      if (!ok) bad.push(`${path}: ${line.trim()}`);
    }
    return bad;
  }

  /** Where each sensitive reference may appear at all. */
  const ONLY_IN: [RegExp, string[]][] = [
    [/internal\.jobs\.syncCatalog\b/, ["./crons.ts"]],
    [/internal\.catalog\.credentials\b/, ["./catalog.ts"]],
    [/\bnew Fleet\(/, ["./fleet.ts", "./catalog.ts"]],
  ];

  test("no module uses catalogFleet except to read the catalog", () => {
    const bad = own.flatMap(([path, source]) =>
      catalogFleetMisuse(path, source),
    );
    expect(bad).toEqual([]);
    const mentions = own.reduce(
      (n, [, s]) => n + [...s.matchAll(/\bcatalogFleet\b/g)].length,
      0,
    );
    expect(mentions).toBeGreaterThanOrEqual(4);
  });

  test("the real catalog's sync, credentials and fleets are referenced only where they belong", () => {
    for (const [re, allowed] of ONLY_IN) {
      const where = own
        .filter(([, s]) => re.test(s))
        .map(([p]) => p)
        .sort();
      expect(where, String(re)).toEqual([...allowed].sort());
    }
  });

  test("the scan catches a bracket call, an alias, an optional call and a destructure", () => {
    for (const sample of [
      'await catalogFleet["syncCatalog"](ctx);',
      "const f = catalogFleet;",
      "await catalogFleet?.syncCatalog(ctx);",
      "const { syncCatalog } = catalogFleet;",
      'import { catalogFleet as cf } from "./catalog";',
      "await catalogFleet.syncCatalog(ctx);",
    ]) {
      expect(catalogFleetMisuse("./servers.ts", sample), sample).not.toEqual(
        [],
      );
    }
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
