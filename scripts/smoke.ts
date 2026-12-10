// A hand-run smoke test on the local backend (`bun run dev:backend` first):
// the component's real Hetzner adapter against the demo's simulated
// Hetzner, end to end over HTTP, as the page drives it. convex-test can't
// route the component's outbound fetch to the app's own HTTP routes, so
// this is the proof of that path. Exits non-zero on any mismatch. Not part
// of `check` or CI. Takes a few minutes: it waits for the crons.
//
//   bun run smoke
import { readFileSync } from "node:fs";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";

function convexUrl(): string {
  if (process.env.VITE_CONVEX_URL) return process.env.VITE_CONVEX_URL;
  const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  const url = /^VITE_CONVEX_URL=(.+)$/m.exec(env)?.[1]?.trim();
  if (!url) throw new Error("no VITE_CONVEX_URL in .env.local");
  return url;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(what: string, ok: boolean, detail?: unknown): void {
  if (!ok) failures += 1;
  const extra = detail === undefined ? "" : ` ${JSON.stringify(detail)}`;
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${ok ? "" : extra}`);
}

function random(n: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(
    bytes,
    (b) => "abcdefghijklmnopqrstuvwxyz234567"[b % 32],
  ).join("");
}

/** Polls `read` until `done` holds or `ms` pass; returns the last value. */
async function until<T>(
  read: () => Promise<T>,
  done: (v: T) => boolean,
  ms: number,
): Promise<T> {
  const end = Date.now() + ms;
  let v = await read();
  while (!done(v) && Date.now() < end) {
    await sleep(2000);
    v = await read();
  }
  return v;
}

const codeOf = (e: unknown) =>
  (e as { data?: { code?: string } }).data?.code ?? String(e);

async function main() {
  const client = new ConvexHttpClient(convexUrl());
  const signedUp = await client.mutation(api.auth.signUpWithUsernamePassword, {
    username: `smoke-${random(12)}`,
    password: random(32),
  });
  if (signedUp.status !== "complete") throw new Error("sign-up failed");
  client.setAuth(signedUp.tokens.accessToken);
  check(
    "sign-up gives a signed-in person",
    (await client.query(api.users.me, {}))?.id === signedUp.tokens.userId,
  );

  const chain = async (id: string) =>
    (await client.query(api.servers.mine, {})).find((c) => c.id === id);
  const latest = async (id: string) => (await chain(id))?.attempts.at(-1);

  // 1. Failover, then the booted signal.
  await client.mutation(api.switches.set, {
    outOfStock: ["fsn1"],
    loseNext: false,
  });
  const first = await client.mutation(api.servers.create, {
    expiry: 5,
    callsHome: true,
  });
  const booted = await until(
    () => latest(first),
    (r) => r?.status === "booted",
    90_000,
  );
  check(
    "a create fails over from fsn1 and lands in nbg1",
    booted?.location === "nbg1",
    booted,
  );
  check(
    "the server calls home and is booted",
    booted?.status === "booted",
    booted?.status,
  );
  const firstChain = await chain(first);
  check(
    "the failed attempt is in the chain",
    firstChain?.attempts[0]?.location === "fsn1" &&
      firstChain?.attempts[0]?.status === "failed",
    firstChain?.attempts.map((a) => [a.location, a.status]),
  );
  check(
    "cost at creation is recorded",
    booted?.costAtCreation?.source === "catalog",
    booted?.costAtCreation,
  );
  const view = await client.query(api.providerView.mine, {});
  const onProvider = view.find(
    (r) => r.providerId === Number(booted?.providerId),
  );
  check(
    "the simulated Hetzner holds it with this fleet's labels",
    onProvider?.labels["convex-fleet/token"] !== undefined &&
      onProvider?.location === "nbg1",
    onProvider,
  );

  // 2. A lost answer, reconciled by tick; never calls home, so bootMissed.
  await client.mutation(api.switches.set, { outOfStock: [], loseNext: true });
  const lost = await client.mutation(api.servers.create, {
    expiry: 5,
    callsHome: false,
  });
  const unknown = await until(
    () => latest(lost),
    (r) => r?.status !== "requested" && r?.status !== "creating",
    60_000,
  );
  check(
    "a lost answer leaves the row unknown, never failed",
    unknown?.status === "unknown",
    unknown?.status,
  );
  const found = await until(
    () => latest(lost),
    (r) => r?.status === "created",
    150_000,
  );
  check(
    "tick finds it by its token: created",
    found?.status === "created",
    found?.status,
  );
  const named = (await client.query(api.providerView.mine, {})).filter((r) =>
    r.name === found?.name ? true : r.name.startsWith(`${found?.name}-`),
  );
  check(
    "no second server was made",
    named.length === 1,
    named.map((r) => r.name),
  );
  const missed = await until(
    () => client.query(api.activity.mine, {}),
    (a) => a.some((e) => e.type === "bootMissed" && e.resource === lost),
    200_000,
  );
  check(
    "a server that never calls home raises bootMissed",
    missed.some((e) => e.type === "bootMissed" && e.resource === lost),
  );
  for (const id of [first, lost])
    await client.mutation(api.servers.remove, { id });

  // 3. Keep the IP, lose the server.
  const ip = await client.mutation(api.ips.create, {});
  const ipRow = async () =>
    (await client.query(api.ips.mine, {})).find((r) => r.id === ip);
  check(
    "a reserved IP is created",
    (await until(ipRow, (r) => r?.status === "created", 60_000))?.status ===
      "created",
  );
  const withIp = await client.mutation(api.servers.create, {
    expiry: 5,
    callsHome: false,
    reservedIp: ip,
  });
  const pinned = await until(
    () => latest(withIp),
    (r) => r?.status === "created",
    60_000,
  );
  check(
    "a server with the IP is pinned to fsn1",
    pinned?.location === "fsn1" && pinned?.reservedIp === ip,
    pinned,
  );
  check(
    "the server answers on the IP",
    pinned?.ip !== undefined && pinned?.ip === (await ipRow())?.ip,
    [pinned?.ip, (await ipRow())?.ip],
  );
  await client.mutation(api.servers.remove, { id: withIp });
  const gone = await until(
    () => latest(withIp),
    (r) => r?.status === "deleted",
    60_000,
  );
  check("the server is deleted", gone?.status === "deleted", gone?.status);
  check("the IP stays live", (await ipRow())?.status === "created");
  const again = await client.mutation(api.servers.create, {
    expiry: 5,
    callsHome: false,
    reservedIp: ip,
  });
  const second = await until(
    () => latest(again),
    (r) => r?.status === "created",
    60_000,
  );
  check(
    "another server takes the same IP",
    second?.status === "created" && second?.ip === (await ipRow())?.ip,
    second,
  );
  await client.mutation(api.servers.remove, { id: again });
  await until(
    () => latest(again),
    (r) => r?.status === "deleted",
    60_000,
  );
  await client.mutation(api.ips.remove, { id: ip });
  check(
    "the IP is deleted",
    (await until(ipRow, (r) => r?.status === "deleted", 90_000))?.status ===
      "deleted",
  );

  // 4. The sweep deletes only its own leak.
  const leak = await client.mutation(api.plant.leak, {});
  const foreign = await client.mutation(api.plant.foreign, {});
  const unlabelled = await client.mutation(api.plant.unlabelled, {});
  const decided = await until(
    async () => {
      try {
        await client.mutation(api.sweep.now, {});
      } catch {
        // Another sweep ran moments ago; the cron sweeps every 2 minutes too.
      }
      await sleep(5000);
      return await client.query(api.sweep.findings, {});
    },
    (f) => f.some((x) => x.providerId === leak && x.action === "deleted"),
    330_000,
  );
  const of = (id: string) => decided.find((f) => f.providerId === id);
  check(
    "the sweep deletes the leak (this fleet's id, no row)",
    of(leak)?.action === "deleted",
    of(leak),
  );
  check(
    "another fleet's server is reported and kept",
    of(foreign)?.action === "reported",
    of(foreign),
  );
  check(
    "an unlabelled server is reported and kept",
    of(unlabelled)?.action === "reported",
    of(unlabelled),
  );
  const left = (await client.query(api.providerView.mine, {})).map((r) =>
    String(r.providerId),
  );
  check(
    "only the leak is gone from the provider",
    !left.includes(leak) && left.includes(foreign) && left.includes(unlabelled),
    left,
  );

  // 5. Adopt what is there.
  const existing = await client.mutation(api.plant.existing, {});
  await client.mutation(api.adopt.existing, { providerId: existing });
  const adopted = await until(
    async () =>
      (await client.query(api.servers.mine, {}))
        .flatMap((c) => c.attempts)
        .find((a) => a.providerId === existing),
    (r) => r !== undefined,
    90_000,
  );
  check(
    "adoption writes an adopted, protected row",
    adopted?.adopted === true && adopted?.protected === true,
    adopted,
  );
  const labelled = await until(
    async () =>
      (await client.query(api.providerView.mine, {})).find(
        (r) => String(r.providerId) === existing,
      ),
    (r) => r?.labels["convex-fleet/token"] !== undefined,
    60_000,
  );
  check(
    "its labels are set in place",
    labelled?.labels["convex-fleet/token"] !== undefined,
    labelled?.labels,
  );
  let refused = "";
  try {
    await client.mutation(api.servers.remove, { id: adopted?.id as string });
  } catch (e) {
    refused = codeOf(e);
  }
  check(
    "delete of an adopted server is PROTECTED",
    refused === "PROTECTED",
    refused,
  );
  await client.mutation(api.adopt.unprotect, { id: adopted?.id as string });
  await client.mutation(api.servers.remove, { id: adopted?.id as string });
  const adoptedGone = await until(
    async () =>
      (await client.query(api.servers.mine, {}))
        .flatMap((c) => c.attempts)
        .find((a) => a.id === adopted?.id),
    (r) => r?.status === "deleted",
    60_000,
  );
  check(
    "after unprotect, it is deleted",
    adoptedGone?.status === "deleted",
    adoptedGone?.status,
  );

  // 6. The catalog, read-only.
  const providers = await client.query(api.catalogView.providers, {});
  const linode = providers.find((p) => p.provider === "linode");
  check(
    "the catalog lists Linode's types, with no token",
    (linode?.types ?? 0) > 0,
    linode,
  );
  console.log(
    `info  catalog: ${providers.map((p) => `${p.provider}=${p.types}`).join(" ")}`,
  );

  console.log(
    failures === 0 ? "\nsmoke: all passed" : `\nsmoke: ${failures} failed`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
