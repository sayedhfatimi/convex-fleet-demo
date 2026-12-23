/// <reference types="vite/client" />
import type { CredentialPurpose } from "@sayedhfatimi/convex-fleet";
import {
  createFakeAdapter,
  registerAdapter,
} from "@sayedhfatimi/convex-fleet/test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { parseBootLine } from "./bootLine";
import { catalogAccounts, catalogFleet } from "./catalog";
import { REGION, TYPE } from "./constants";
import { fleet } from "./fleet";
import { tagOf } from "./guard";
import { type Demo, drain, settle, setup, signUp } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const SITE = "https://demo.test";

async function createFor(t: Demo, person: string, callsHome = true) {
  return await t.run((ctx) =>
    fleet.createServer(ctx, {
      region: REGION,
      name: `${tagOf(person)}-1`,
      tenant: person,
      bootParams: { callsHome },
    }),
  );
}

/** Every purpose the component asks for: a missing one fails to compile. */
const EVERY_PURPOSE = Object.keys({
  create: true,
  read: true,
  delete: true,
  power: true,
  list: true,
  catalog: true,
  quota: true,
  price: true,
} satisfies Record<CredentialPurpose, true>) as CredentialPurpose[];
const NOT_CATALOG = EVERY_PURPOSE.filter(
  (p) => p !== "catalog" && p !== "quota",
);

describe("the catalog fleet's credentials", () => {
  const ask = (t: Demo, purpose: string, account = "vultr") =>
    t.query(internal.catalog.credentials, {
      account,
      purpose: purpose as "catalog",
      fleetId: "demotest",
    });

  test("refuse create, delete, list, read and power by throwing; give catalog and quota", async () => {
    const { t } = setup();
    vi.stubEnv("HETZNER_CATALOG_TOKEN", "read-only-test-token");
    // A throw, not `null`: since 0.4.0 `null` means the account has no
    // credentials here (skipped quietly, or `NOT_CONFIGURED`), so a purpose
    // the account can't serve throws, and the component reports CREDENTIALS.
    for (const account of ["vultr", "hetzner"]) {
      for (const purpose of NOT_CATALOG) {
        await expect(ask(t, purpose, account), purpose).rejects.toThrow(
          /catalog and quota/,
        );
      }
    }
    expect(await ask(t, "catalog")).toEqual({ token: "public" });
    expect(await ask(t, "quota", "linode")).toEqual({ token: "public" });
    expect(await ask(t, "catalog", "hetzner")).toEqual({
      token: "read-only-test-token",
    });
  });

  test("an account with no variables set has no credentials, for every purpose", async () => {
    const { t } = setup();
    vi.stubEnv("HETZNER_CATALOG_TOKEN", "");
    for (const purpose of EVERY_PURPOSE) {
      expect(await ask(t, purpose, "hetzner"), purpose).toBeNull();
    }
  });

  test("a half-set AWS pair is declared, and its catalog call throws naming the unset variable", async () => {
    const { t } = setup();
    vi.stubEnv("AWS_CATALOG_ACCESS_KEY_ID", "AKIATEST");
    vi.stubEnv("AWS_CATALOG_SECRET_ACCESS_KEY", "");
    // Declared, so the hourly sync asks for it and fails loudly with
    // CREDENTIALS, instead of AWS dropping out of the catalog unseen.
    expect(catalogAccounts().map((a) => a.id)).toContain("aws");
    await expect(ask(t, "catalog", "aws")).rejects.toThrow(
      /AWS_CATALOG_SECRET_ACCESS_KEY/,
    );
    vi.stubEnv("AWS_CATALOG_ACCESS_KEY_ID", "");
    vi.stubEnv("AWS_CATALOG_SECRET_ACCESS_KEY", "secret");
    expect(catalogAccounts().map((a) => a.id)).toContain("aws");
    await expect(ask(t, "catalog", "aws")).rejects.toThrow(
      /AWS_CATALOG_ACCESS_KEY_ID/,
    );
  });

  test("a fully set account is declared and given its credentials", async () => {
    const { t } = setup();
    vi.stubEnv("AWS_CATALOG_ACCESS_KEY_ID", "AKIATEST");
    vi.stubEnv("AWS_CATALOG_SECRET_ACCESS_KEY", "secret");
    vi.stubEnv("DO_CATALOG_TOKEN", "do-read-token");
    const ids = catalogAccounts().map((a) => a.id);
    expect(ids).toContain("aws");
    expect(ids).toContain("digitalocean");
    expect(await ask(t, "catalog", "aws")).toEqual({
      accessKeyId: "AKIATEST",
      secretAccessKey: "secret",
    });
    expect(await ask(t, "catalog", "digitalocean")).toEqual({
      token: "do-read-token",
    });
  });

  test("an account with none of its variables set is not declared", () => {
    vi.stubEnv("HETZNER_CATALOG_TOKEN", "");
    vi.stubEnv("DO_CATALOG_TOKEN", "");
    vi.stubEnv("AWS_CATALOG_ACCESS_KEY_ID", "");
    vi.stubEnv("AWS_CATALOG_SECRET_ACCESS_KEY", "");
    expect(catalogAccounts().map((a) => a.id)).toEqual(["vultr", "linode"]);
    vi.stubEnv("HETZNER_CATALOG_TOKEN", "read-only-test-token");
    expect(catalogAccounts().map((a) => a.id)).toEqual([
      "hetzner",
      "vultr",
      "linode",
    ]);
  });

  test("throw when the deployment's FLEET_ID is unset", async () => {
    const { t } = setup();
    vi.stubEnv("FLEET_ID", "");
    await expect(ask(t, "catalog")).rejects.toThrow(/FLEET_ID/);
  });

  test("refuse another fleet id with null, for every purpose", async () => {
    const { t } = setup();
    vi.stubEnv("HETZNER_CATALOG_TOKEN", "read-only-test-token");
    // The fleet-id check runs before the purpose check: another fleet's
    // jobs get `null`, never a throw, whatever the purpose.
    for (const account of ["vultr", "hetzner"]) {
      for (const purpose of EVERY_PURPOSE) {
        expect(
          await t.query(internal.catalog.credentials, {
            account,
            purpose: purpose as "catalog",
            fleetId: "prod",
          }),
          `${account} ${purpose}`,
        ).toBeNull();
      }
    }
  });

  test("catalog sync stores Vultr and Linode with no token", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    registerAdapter("vultr", createFakeAdapter({ provider: "vultr" }));
    registerAdapter("linode", createFakeAdapter({ provider: "linode" }));
    await t.mutation(internal.jobs.syncCatalog, {});
    await drain(t);
    for (const account of ["vultr", "linode"]) {
      const view = await t.run((ctx) => catalogFleet.catalog(ctx, { account }));
      expect(view.types.length, account).toBeGreaterThan(0);
    }
  });
});

describe("the catalog view", () => {
  const awsOf = async (t: Demo) =>
    (await t.query(api.catalogView.providers, {})).find(
      (p) => p.provider === "aws",
    );

  test("a half-set AWS pair is shown as not configured; both set, configured", async () => {
    const { t } = setup();
    vi.stubEnv("AWS_CATALOG_ACCESS_KEY_ID", "AKIATEST");
    vi.stubEnv("AWS_CATALOG_SECRET_ACCESS_KEY", "");
    // Declared, so its sync fails loudly in the logs, but the page says
    // it isn't configured rather than "not synced yet" forever.
    expect(catalogAccounts().map((a) => a.id)).toContain("aws");
    expect(await awsOf(t)).toMatchObject({ configured: false });
    vi.stubEnv("AWS_CATALOG_SECRET_ACCESS_KEY", "secret");
    expect(await awsOf(t)).toMatchObject({ configured: true });
    vi.stubEnv("AWS_CATALOG_ACCESS_KEY_ID", "");
    vi.stubEnv("AWS_CATALOG_SECRET_ACCESS_KEY", "");
    expect(await awsOf(t)).toMatchObject({ configured: false });
  });
});

describe("the simulated fleet", () => {
  test("never calls its credentials handle", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id } = await signUp(t);
    const row = await createFor(t, id);
    await drain(t);
    // The handle throws: had it been called, the create would have failed
    // with CREDENTIALS. The fake made the server and the row is created.
    expect(fake.resources("server")).toHaveLength(1);
    expect(await t.run((ctx) => fleet.get(ctx, row))).toMatchObject({
      status: "created",
      account: "sim-a",
      location: "fsn1",
    });
    expect(fake.calls.map((c) => c.method)).toContain("servers.create");
  });

  test("a booted event lands in its owner's activity", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id, as } = await signUp(t);
    await createFor(t, id);
    // Not `drain`: that would run the 2-minute boot deadline too.
    await settle(t);
    const create = fake.calls.find((c) => c.method === "servers.create");
    const script =
      (create?.args[0] as { bootScript?: string } | undefined)?.bootScript ??
      "";
    const call = parseBootLine(script);
    expect(call?.url).toBe(`${SITE}/fleet/booted`);
    // A token in the query string is refused, as anywhere but the body.
    const inQuery = await t.fetch(`/fleet/booted?t=${call?.token}`, {
      method: "POST",
    });
    expect(inQuery.status).toBe(404);
    const res = await t.fetch("/fleet/booted", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: call?.token }),
    });
    expect(res.status).toBe(204);
    await settle(t);
    const activity = await as.query(api.activity.mine, {});
    expect(activity.map((a) => a.type)).toContain("booted");
  });

  test("render writes the URL and the token only when callsHome", async () => {
    const { t } = setup();
    const bootedUrl = `${SITE}/fleet/booted`;
    const bootToken = "x".repeat(43);
    const render = (callsHome: unknown) =>
      t.query(internal.bootScript.render, {
        id: "row",
        tenant: null,
        bootedUrl,
        bootToken,
        params: { callsHome } as Record<string, boolean>,
      });
    const calls = await render(true);
    expect(parseBootLine(calls)).toEqual({ url: bootedUrl, token: bootToken });
    expect(calls).not.toContain("?t=");
    for (const no of [false, "yes"]) {
      const script = await render(no);
      expect(script).not.toContain(bootToken);
      expect(script).not.toContain(bootedUrl);
    }
  });

  test("render writes no call-home line when the core gives no booted URL", async () => {
    // Since 0.5.0 `bootUrlBase` is optional, and without it the core calls
    // the boot script with `bootedUrl` and `bootToken` both null. The demo
    // always declares a base, but a script that calls home must still
    // render without one: there is nothing to call.
    const { t } = setup();
    const script = await t.query(internal.bootScript.render, {
      id: "row",
      tenant: null,
      bootedUrl: null,
      bootToken: null,
      params: { callsHome: true },
    });
    expect(script.startsWith("#cloud-config\n")).toBe(true);
    expect(parseBootLine(script)).toBeNull();
    expect(script).not.toContain("curl");
    expect(script).not.toContain("null");
  });

  test("a sweepDeleted event for a deleted planted server lands in its visitor's activity", async () => {
    const { t } = setup();
    const { id, as } = await signUp(t);
    await t.run((ctx) =>
      ctx.db.insert("fakeResources", {
        account: "sim-a",
        kind: "server",
        providerId: 77,
        providerKey: "77",
        name: `${tagOf(id)}-leak`,
        labels: {},
        state: "deleted",
        createdAt: Date.now(),
        deletedAt: Date.now(),
        visitorTag: tagOf(id),
        planted: "leak",
      }),
    );
    await t.mutation(internal.events.record, {
      event: {
        type: "sweepDeleted",
        account: "sim-a",
        kind: "server",
        providerId: "77",
        runId: "run",
      },
    });
    // Nobody's resource: dropped.
    await t.mutation(internal.events.record, {
      event: {
        type: "sweepReported",
        account: "sim-a",
        kind: "server",
        providerId: "78",
        runId: "run",
        reason: "unlabelled",
      },
    });
    const activity = await as.query(api.activity.mine, {});
    expect(activity.map((a) => a.type)).toEqual(["sweepDeleted"]);
    expect(
      await t.run((ctx) => ctx.db.query("activity").collect()),
    ).toHaveLength(1);
  });

  test("the provider view and activity list only the caller's", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    await createFor(t, a.id);
    await drain(t);
    for (const [who, tag] of [
      [a, tagOf(a.id)],
      [b, tagOf(b.id)],
    ] as const) {
      await t.run((ctx) =>
        ctx.db.insert("fakeResources", {
          account: "sim-a",
          kind: "server",
          providerId: who === a ? 1 : 2,
          providerKey: who === a ? "1" : "2",
          name: `${tag}-1`,
          labels: {},
          state: "running",
          createdAt: Date.now(),
          visitorTag: tag,
        }),
      );
    }
    const viewA = await a.as.query(api.providerView.mine, {});
    expect(viewA.map((r) => r.providerId)).toEqual([1]);
    const viewB = await b.as.query(api.providerView.mine, {});
    expect(viewB.map((r) => r.providerId)).toEqual([2]);
    expect((await a.as.query(api.activity.mine, {})).length).toBeGreaterThan(0);
    expect(await b.as.query(api.activity.mine, {})).toEqual([]);
    await expect(t.query(api.activity.mine, {})).rejects.toMatchObject({
      data: { code: "UNAUTHENTICATED" },
    });
  });

  test("an event about a later attempt is recorded under the chain's first id", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { id: person, as } = await signUp(t);
    fake.setStock("fsn1", TYPE, false);
    const first = await createFor(t, person);
    await settle(t);
    const latest = await t.run((ctx) => fleet.get(ctx, first));
    expect(latest?.attemptOf).toBe(first);
    await t.mutation(internal.events.record, {
      event: { type: "deleteStuck", id: latest?.id as string, reason: "busy" },
    });
    const activity = await as.query(api.activity.mine, {});
    expect(activity[0]).toMatchObject({ type: "deleteStuck", resource: first });
  });

  test("were two people to share a tag, a sweep event for it goes to nobody", async () => {
    const { t } = setup();
    const a = await signUp(t);
    // Another person already holding the tag the next id would get can't be
    // staged with a chosen id; a duplicate tag on an existing row stands in.
    await t.run(async (ctx) => {
      const b = await ctx.db.insert("users", { createdAt: 0, serial: 0 });
      await ctx.db.patch(b, { tag: tagOf(a.id) });
    });
    const people = await t.run((ctx) =>
      ctx.db
        .query("users")
        .withIndex("by_tag", (q) => q.eq("tag", tagOf(a.id)))
        .collect(),
    );
    expect(people).toHaveLength(2);
    // Two people on one tag: sweep events for that tag go to nobody.
    await t.run((ctx) =>
      ctx.db.insert("fakeResources", {
        account: "sim-a",
        kind: "server",
        providerId: 90,
        providerKey: "90",
        name: `${tagOf(a.id)}-x`,
        labels: {},
        state: "deleted",
        createdAt: 0,
        visitorTag: tagOf(a.id),
      }),
    );
    await t.mutation(internal.events.record, {
      event: {
        type: "sweepDeleted",
        account: "sim-a",
        kind: "server",
        providerId: "90",
        runId: "run",
      },
    });
    expect(await a.as.query(api.activity.mine, {})).toEqual([]);
  });
});
