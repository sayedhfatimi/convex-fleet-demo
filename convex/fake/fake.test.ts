/// <reference types="vite/client" />
import { Fleet } from "@sayedhfatimi/convex-fleet";
import { afterEach, describe, expect, test, vi } from "vitest";
import { components, internal } from "../_generated/api";
import { bootLine, parseBootLine } from "../bootLine";
import { type Demo, drain, setup } from "../test.setup";
import { insert } from "./hetzner";
import { JANITOR_AGE_MS } from "./janitor";

const KEY = "testkey";
const SITE = "https://demo.test";
const TOKEN = "a".repeat(43);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function call(
  t: Demo,
  method: string,
  path: string,
  body?: unknown,
  account = "sim-a",
  key = KEY,
) {
  const res = await t.fetch(`/fake/${key}/${account}/v1${path}`, {
    method,
    ...(body === undefined
      ? {}
      : {
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
        }),
  });
  const text = await res.text();
  return {
    status: res.status,
    // biome-ignore lint/suspicious/noExplicitAny: Hetzner replies, read loosely in assertions.
    json: (text === "" ? null : JSON.parse(text)) as Record<string, any>,
  };
}

const server = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  location: "fsn1",
  server_type: "cpx22",
  image: "ubuntu-24.04",
  start_after_create: true,
  labels: { "convex-fleet/fleet": "demotest", "convex-fleet/token": "tok1" },
  ssh_keys: [],
  firewalls: [],
  ...extra,
});

async function setSwitches(
  t: Demo,
  visitorTag: string,
  s: { outOfStock?: string[]; loseNext?: boolean },
) {
  await t.run((ctx) =>
    ctx.db.insert("fakeSwitches", {
      visitorTag,
      outOfStock: s.outOfStock ?? [],
      loseNext: s.loseNext ?? false,
    }),
  );
}

async function scheduledBoots(t: Demo) {
  const all = await t.run((ctx) =>
    ctx.db.system.query("_scheduled_functions").collect(),
  );
  return all.filter((f) => f.name.includes("fake/boot"));
}

describe("the simulated Hetzner", () => {
  test("a wrong key is 404, and so is an unknown account", async () => {
    const { t } = setup();
    expect(
      (await call(t, "GET", "/servers", undefined, "sim-a", "nope")).status,
    ).toBe(404);
    expect((await call(t, "GET", "/servers", undefined, "sim-c")).status).toBe(
      404,
    );
    expect((await call(t, "GET", "/servers")).status).toBe(200);
  });

  test("create then list by label_selector finds it", async () => {
    const { t } = setup();
    const made = await call(t, "POST", "/servers", server("abcdef-1"));
    expect(made.status).toBe(201);
    expect(made.json.server).toMatchObject({
      name: "abcdef-1",
      status: "initializing",
      location: { name: "fsn1" },
      server_type: { name: "cpx22" },
      labels: { "convex-fleet/token": "tok1" },
    });
    await call(t, "POST", "/servers", server("abcdef-2", { labels: {} }));
    const found = await call(
      t,
      "GET",
      "/servers?label_selector=convex-fleet/token==tok1&page=1&per_page=50",
    );
    expect(found.json.servers.map((s: { name: string }) => s.name)).toEqual([
      "abcdef-1",
    ]);
    expect(found.json.meta.pagination).toMatchObject({
      page: 1,
      next_page: null,
    });
    const one = await call(t, "GET", `/servers/${made.json.server.id}`);
    expect(one.json.server.id).toBe(made.json.server.id);
  });

  test("names are unique per account (409 uniqueness_error)", async () => {
    const { t } = setup();
    await call(t, "POST", "/servers", server("abcdef-1"));
    const again = await call(t, "POST", "/servers", server("abcdef-1"));
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe("uniqueness_error");
    const otherAccount = await call(
      t,
      "POST",
      "/servers",
      server("abcdef-1"),
      "sim-b",
    );
    expect(otherAccount.status).toBe(201);
  });

  test("out of stock answers 412 resource_unavailable", async () => {
    const { t } = setup();
    await setSwitches(t, "abcdef", { outOfStock: ["fsn1"] });
    const refused = await call(t, "POST", "/servers", server("abcdef-1"));
    expect(refused.status).toBe(412);
    expect(refused.json.error.code).toBe("resource_unavailable");
    // Only that visitor's stock: another's create goes through.
    expect((await call(t, "POST", "/servers", server("zzzzzz-1"))).status).toBe(
      201,
    );
  });

  test("loseNext makes the server and answers 503, once", async () => {
    const { t } = setup();
    await setSwitches(t, "abcdef", { loseNext: true });
    const lost = await call(t, "POST", "/servers", server("abcdef-1"));
    expect(lost.status).toBe(503);
    const listed = await call(t, "GET", "/servers");
    expect(listed.json.servers).toHaveLength(1);
    expect((await call(t, "POST", "/servers", server("abcdef-2"))).status).toBe(
      201,
    );
  });

  test("the 2,001st resource answers 403 resource_limit_exceeded", async () => {
    const { t } = setup();
    await call(t, "POST", "/servers", server("abcdef-1"));
    await t.run(async (ctx) => {
      const meta = await ctx.db.query("fakeMeta").first();
      if (meta) await ctx.db.patch(meta._id, { live: 2000 });
    });
    const full = await call(t, "POST", "/servers", server("abcdef-2"));
    expect(full.status).toBe(403);
    expect(full.json.error.code).toBe("resource_limit_exceeded");
    const ip = await call(t, "POST", "/primary_ips", {
      name: "abcdef-ip1",
      type: "ipv4",
      location: "fsn1",
      auto_delete: false,
      labels: {},
    });
    expect(ip.status).toBe(403);
  });

  test("a create whose user_data holds the call-home line schedules one POST of the token to the booted URL, and stores no script", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const url = `${SITE}/fleet/booted`;
    const script = `#cloud-config\nruncmd:\n${bootLine(url, TOKEN)}\n`;
    await call(
      t,
      "POST",
      "/servers",
      server("abcdef-1", { user_data: script }),
    );
    const boots = await scheduledBoots(t);
    expect(boots).toHaveLength(1);
    expect(boots[0]?.args).toEqual([{ url, token: TOKEN }]);
    const delay = (boots[0]?.scheduledTime ?? 0) - Date.now();
    expect(delay).toBeGreaterThanOrEqual(5000);
    expect(delay).toBeLessThanOrEqual(20_000);
    const rows = await t.run((ctx) => ctx.db.query("fakeResources").collect());
    expect(JSON.stringify(rows)).not.toContain(TOKEN);
    expect(JSON.stringify(rows)).not.toContain("cloud-config");
    // One POST, to that URL with no query, the token in a JSON body.
    const fetched: { url: string; body: unknown; type: string | null }[] = [];
    vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
      fetched.push({
        url: String(u),
        body: JSON.parse(String(init?.body)),
        type: new Headers(init?.headers).get("content-type"),
      });
      return new Response(null, { status: 204 });
    });
    try {
      await drain(t);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(fetched).toEqual([
      { url, body: { token: TOKEN }, type: "application/json" },
    ]);
  });

  test("a call-home line to another host, or with a malformed token, schedules nothing", async () => {
    const { t } = setup();
    const script = [
      bootLine("https://evil.test/fleet/booted", TOKEN),
      bootLine(`${SITE}.evil.test/fleet/booted`, TOKEN),
      bootLine(`${SITE}/fleet/booted?t=${TOKEN}`, TOKEN),
      bootLine(`${SITE}/fleet/booted`, "short"),
      `curl -X POST "${SITE}/fleet/booted?t=${TOKEN}"`,
    ].join("\n");
    await call(
      t,
      "POST",
      "/servers",
      server("abcdef-1", { user_data: script }),
    );
    expect(await scheduledBoots(t)).toHaveLength(0);
  });

  test("a create without a call-home line schedules nothing", async () => {
    const { t } = setup();
    await call(
      t,
      "POST",
      "/servers",
      server("abcdef-1", { user_data: "#!/bin/sh\necho hi\n" }),
    );
    await call(t, "POST", "/servers", server("abcdef-2"));
    expect(await scheduledBoots(t)).toHaveLength(0);
  });

  test("the boot line round-trips through its parser, and nothing else parses", () => {
    const url = `${SITE}/fleet/booted`;
    expect(parseBootLine(`x\n${bootLine(url, TOKEN)}\ny`)).toEqual({
      url,
      token: TOKEN,
    });
    expect(
      parseBootLine(bootLine(url, TOKEN).replace("POST", "GET")),
    ).toBeNull();
    expect(parseBootLine(`${bootLine(url, TOKEN)} `)).toBeNull();
    expect(parseBootLine("")).toBeNull();
  });

  test("PUT /servers/{id} replaces the labels", async () => {
    const { t } = setup();
    const made = await call(t, "POST", "/servers", server("abcdef-1"));
    const id = made.json.server.id;
    const put = await call(t, "PUT", `/servers/${id}`, {
      labels: { a: "1" },
    });
    expect(put.json.server.labels).toEqual({ a: "1" });
    const byOldToken = await call(
      t,
      "GET",
      "/servers?label_selector=convex-fleet/token==tok1",
    );
    expect(byOldToken.json.servers).toHaveLength(0);
  });

  test("GET /images?type=snapshot answers an empty page; system images by name", async () => {
    const { t } = setup();
    const snaps = await call(
      t,
      "GET",
      "/images?type=snapshot&page=1&per_page=50",
    );
    expect(snaps.status).toBe(200);
    expect(snaps.json.images).toEqual([]);
    expect(snaps.json.meta.pagination.next_page).toBeNull();
    const system = await call(
      t,
      "GET",
      "/images?type=system&name=ubuntu-24.04",
    );
    expect(system.json.images.map((i: { name: string }) => i.name)).toEqual([
      "ubuntu-24.04",
      "ubuntu-24.04",
    ]);
    expect((await call(t, "GET", "/images/1")).status).toBe(404);
  });

  test("a deleted resource is a 404 tombstone, found by provider id", async () => {
    const { t } = setup();
    const made = await call(t, "POST", "/servers", server("abcdef-1"));
    const id: number = made.json.server.id;
    expect((await call(t, "DELETE", `/servers/${id}`)).status).toBe(200);
    expect((await call(t, "GET", `/servers/${id}`)).status).toBe(404);
    expect((await call(t, "GET", "/servers")).json.servers).toHaveLength(0);
    const tomb = await t.run((ctx) =>
      ctx.db
        .query("fakeResources")
        .withIndex("by_account_kind_providerId", (q) =>
          q.eq("account", "sim-a").eq("kind", "server").eq("providerId", id),
        )
        .unique(),
    );
    expect(tomb).toMatchObject({ state: "deleted", visitorTag: "abcdef" });
  });

  test("public_net.ipv4 assigns the IP, a server delete unassigns it, and deleting an IP on a running server answers 422 must_be_unassigned", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const ip = await call(t, "POST", "/primary_ips", {
      name: "abcdef-ip1",
      type: "ipv4",
      location: "fsn1",
      auto_delete: false,
      labels: {},
    });
    expect(ip.status).toBe(201);
    const ipId: number = ip.json.primary_ip.id;
    const made = await call(
      t,
      "POST",
      "/servers",
      server("abcdef-1", {
        public_net: { enable_ipv4: true, enable_ipv6: true, ipv4: ipId },
      }),
    );
    expect(made.json.server.public_net.ipv4.ip).toBe(ip.json.primary_ip.ip);
    const sid: number = made.json.server.id;
    expect(
      (await call(t, "GET", `/primary_ips/${ipId}`)).json.primary_ip
        .assignee_id,
    ).toBe(sid);
    vi.advanceTimersByTime(5000);
    expect((await call(t, "GET", `/servers/${sid}`)).json.server.status).toBe(
      "running",
    );
    const refused = await call(t, "DELETE", `/primary_ips/${ipId}`);
    expect(refused.status).toBe(422);
    expect(refused.json.error.code).toBe("must_be_unassigned");
    expect(
      (await call(t, "POST", `/primary_ips/${ipId}/actions/unassign`)).status,
    ).toBe(422);
    await call(t, "DELETE", `/servers/${sid}`);
    expect(
      (await call(t, "GET", `/primary_ips/${ipId}`)).json.primary_ip
        .assignee_id,
    ).toBeNull();
    expect((await call(t, "DELETE", `/primary_ips/${ipId}`)).status).toBe(204);
  });

  test("an IP in another location, or already assigned, is refused at create", async () => {
    const { t } = setup();
    const ip = await call(t, "POST", "/primary_ips", {
      name: "abcdef-ip1",
      type: "ipv4",
      location: "nbg1",
      auto_delete: false,
      labels: {},
    });
    const ipv4 = ip.json.primary_ip.id;
    const net = { public_net: { enable_ipv4: true, ipv4 } };
    expect(
      (await call(t, "POST", "/servers", server("abcdef-1", net))).status,
    ).toBe(422);
    const ok = await call(
      t,
      "POST",
      "/servers",
      server("abcdef-2", { ...net, location: "nbg1" }),
    );
    expect(ok.status).toBe(201);
    expect(
      (
        await call(
          t,
          "POST",
          "/servers",
          server("abcdef-3", { ...net, location: "nbg1" }),
        )
      ).status,
    ).toBe(409);
  });

  test("firewalls and keys: create, rules, apply, fingerprint uniqueness, in-use delete", async () => {
    const { t } = setup();
    const fw = await call(t, "POST", "/firewalls", {
      name: "web-cf-demotest-x",
      labels: {},
      rules: [
        {
          direction: "in",
          protocol: "tcp",
          port: "443",
          source_ips: ["0.0.0.0/0"],
        },
      ],
    });
    expect(fw.status).toBe(201);
    const fwId = fw.json.firewall.id;
    const key = {
      name: "demo-1",
      public_key: "ssh-ed25519 AAAAtest a",
      labels: {},
    };
    const k = await call(t, "POST", "/ssh_keys", key);
    expect(k.status).toBe(201);
    expect(k.json.ssh_key.fingerprint).toMatch(
      /^([0-9a-f]{2}:){15}[0-9a-f]{2}$/,
    );
    const dup = await call(t, "POST", "/ssh_keys", {
      ...key,
      name: "demo-2",
      public_key: "ssh-ed25519 AAAAtest b",
    });
    expect(dup.status).toBe(409);
    const made = await call(
      t,
      "POST",
      "/servers",
      server("abcdef-1", {
        firewalls: [{ firewall: fwId }],
        ssh_keys: [k.json.ssh_key.id],
      }),
    );
    expect(made.json.server.public_net.firewalls).toEqual([
      { id: fwId, status: "applied" },
    ]);
    expect(
      (await call(t, "GET", `/firewalls/${fwId}`)).json.firewall.applied_to,
    ).toHaveLength(1);
    expect(
      (await call(t, "DELETE", `/firewalls/${fwId}`)).json.error.code,
    ).toBe("resource_in_use");
    const set = await call(t, "POST", `/firewalls/${fwId}/actions/set_rules`, {
      rules: [],
    });
    expect(set.status).toBe(200);
    expect(
      (await call(t, "GET", `/firewalls/${fwId}`)).json.firewall.rules,
    ).toEqual([]);
    await call(t, "POST", `/firewalls/${fwId}/actions/remove_from_resources`, {
      remove_from: [{ type: "server", server: { id: made.json.server.id } }],
    });
    expect((await call(t, "DELETE", `/firewalls/${fwId}`)).status).toBe(204);
  });

  test("power actions change the state", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const id = (await call(t, "POST", "/servers", server("abcdef-1"))).json
      .server.id;
    vi.advanceTimersByTime(4000);
    await call(t, "POST", `/servers/${id}/actions/shutdown`);
    expect((await call(t, "GET", `/servers/${id}`)).json.server.status).toBe(
      "off",
    );
    await call(t, "POST", `/servers/${id}/actions/poweron`);
    expect((await call(t, "GET", `/servers/${id}`)).json.server.status).toBe(
      "running",
    );
  });

  test("the janitor drops servers, IPs and planted resources older than 2 hours", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    await call(t, "POST", "/servers", server("abcdef-1"));
    await call(t, "POST", "/primary_ips", {
      name: "abcdef-ip1",
      type: "ipv4",
      location: "fsn1",
      labels: {},
    });
    const gone = (await call(t, "POST", "/servers", server("abcdef-2"))).json
      .server.id;
    await call(t, "DELETE", `/servers/${gone}`);
    await t.run((ctx) =>
      insert(ctx, {
        account: "sim-a",
        kind: "firewall",
        name: "planted-fw",
        labels: {},
        state: "created",
        createdAt: Date.now(),
        planted: "unlabelled",
        visitorTag: "abcdef",
      }),
    );
    vi.advanceTimersByTime(JANITOR_AGE_MS + 1000);
    const young = (await call(t, "POST", "/servers", server("abcdef-3"))).json
      .server.id;
    await t.mutation(internal.fake.janitor.run, {});
    const rows = await t.run((ctx) => ctx.db.query("fakeResources").collect());
    expect(rows.map((r) => r.providerId)).toEqual([young]);
    const meta = await t.run((ctx) => ctx.db.query("fakeMeta").first());
    expect(meta?.live).toBe(1);
  });

  test("the janitor keeps materialised firewalls and keys", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    await call(t, "POST", "/firewalls", {
      name: "web-cf-x",
      labels: {},
      rules: [],
    });
    await call(t, "POST", "/ssh_keys", {
      name: "demo-cf-x",
      public_key: "ssh-ed25519 AAAAk c",
      labels: {},
    });
    vi.advanceTimersByTime(JANITOR_AGE_MS + 1000);
    await t.mutation(internal.fake.janitor.run, {});
    expect((await call(t, "GET", "/firewalls")).json.firewalls).toHaveLength(1);
    expect((await call(t, "GET", "/ssh_keys")).json.ssh_keys).toHaveLength(1);
  });

  test("server_types and pricing mirror the synced Hetzner catalog, else the stand-in", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const standIn = await call(t, "GET", "/server_types");
    expect(
      standIn.json.server_types.map((s: { name: string }) => s.name),
    ).toEqual(["cpx22", "cx23", "cax11"]);
    // A real Hetzner account synced (the shipped fake standing in for it).
    vi.stubEnv("HETZNER_CATALOG_TOKEN", "read-only-test-token");
    fake.setPrice("hel1", "cpx22", { hourly: "0.0123", monthly: "7.6543" });
    const real = new Fleet(components.fleet, {
      fleetId: "demotest",
      accounts: [{ id: "hetzner", provider: "hetzner" }],
      credentials: { query: internal.catalog.credentials },
      bootUrlBase: `${SITE}/fleet/booted`,
    });
    await t.run((ctx) => real.syncCatalog(ctx));
    await drain(t);
    const types = (await call(t, "GET", "/server_types")).json.server_types;
    expect(types.map((s: { name: string }) => s.name)).toEqual(["cpx22"]);
    expect(
      types[0].prices.find((p: { location: string }) => p.location === "hel1"),
    ).toMatchObject({
      price_hourly: { net: "0.0123" },
      price_monthly: { net: "7.6543" },
    });
    const pricing = await call(t, "GET", "/pricing");
    expect(pricing.json.pricing.currency).toBe("EUR");
  });

  test("a real shortage never reaches the simulated Hetzner: stock is the visitor's switch", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    vi.stubEnv("HETZNER_CATALOG_TOKEN", "read-only-test-token");
    fake.setStock("fsn1", "cpx22", false);
    fake.withdraw("cpx22", "hel1");
    const real = new Fleet(components.fleet, {
      fleetId: "demotest",
      accounts: [{ id: "hetzner", provider: "hetzner" }],
      credentials: { query: internal.catalog.credentials },
      bootUrlBase: `${SITE}/fleet/booted`,
    });
    await t.run((ctx) => real.syncCatalog(ctx));
    await drain(t);
    // Out of stock at fsn1 and withdrawn at hel1 on the real Hetzner:
    // the simulated one still offers it in all three.
    expect((await call(t, "POST", "/servers", server("abcdef-1"))).status).toBe(
      201,
    );
    expect(
      (
        await call(
          t,
          "POST",
          "/servers",
          server("abcdef-2", { location: "hel1" }),
        )
      ).status,
    ).toBe(201);
  });

  test("text a visitor sees never carries the route key", async () => {
    const { scrubKey } = await import("../errors");
    expect(
      scrubKey(`fetch https://demo.test/fake/${KEY}/sim-a/v1/servers failed`),
    ).toBe("fetch https://demo.test/fake/<key>/sim-a/v1/servers failed");
    expect(scrubKey(undefined)).toBeUndefined();
  });
});
