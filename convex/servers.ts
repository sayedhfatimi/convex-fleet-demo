import type { ResourceInfo } from "@sayedhfatimi/convex-fleet";
import { vResourceInfo } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import {
  IP_LAST_MINUTES_MS,
  IP_LIFETIME_MS,
  MAX_LIVE_SERVERS,
  REGION,
} from "./constants";
import {
  DAILY_LIMIT,
  IP_EXPIRING,
  NOT_YOURS,
  refuse,
  scrubKey,
  YOUR_DAILY_CREATES,
  YOUR_LIMIT,
} from "./errors";
import { fleet } from "./fleet";
import { owns, signedIn, tagOf, throttle } from "./guard";
import { rateLimiter } from "./limits";

/** A row in one of these is still the person's: it counts against their limit. */
export const LIVE = new Set([
  "requested",
  "creating",
  "unknown",
  "created",
  "booted",
  "deleting",
]);

const PAGE = 100;

/** Every row of a kind the person is tenant of, newest first (bounded). */
export async function rowsOf(
  ctx: QueryCtx | MutationCtx,
  person: Id<"users">,
  kind: "server" | "reservedIp",
  max = 500,
): Promise<ResourceInfo[]> {
  const out: ResourceInfo[] = [];
  let cursor: string | null = null;
  for (;;) {
    const { page, isDone, continueCursor } = await fleet.list(ctx, {
      tenant: person,
      kind,
      paginationOpts: { numItems: PAGE, cursor },
    });
    out.push(...page);
    if (isDone || out.length >= max) return out;
    cursor = continueCursor;
  }
}

/** A row as a visitor may see it: its failure text without the route key. */
export const scrubbed = (r: ResourceInfo): ResourceInfo =>
  r.failure === undefined ? r : { ...r, failure: scrubKey(r.failure) };

/** The next number for one of the person's names. */
export async function nextSerial(
  ctx: MutationCtx,
  person: Id<"users">,
): Promise<number> {
  const user = await ctx.db.get("users", person);
  const serial = (user?.serial ?? 0) + 1;
  await ctx.db.patch("users", person, { serial });
  return serial;
}

/** Checks a person's and the demo's create budgets; spends nothing. */
export async function checkCreates(
  ctx: MutationCtx,
  person: Id<"users">,
): Promise<void> {
  const mine = await rateLimiter.check(ctx, "createsPerPerson", {
    key: person,
  });
  const daily = await rateLimiter.check(ctx, "createsDaily");
  if (!mine.ok) refuse("YOUR_DAILY_LIMIT", YOUR_DAILY_CREATES);
  if (!daily.ok) refuse("DAILY_LIMIT", DAILY_LIMIT);
}

export async function spendCreates(
  ctx: MutationCtx,
  person: Id<"users">,
): Promise<void> {
  await rateLimiter.limit(ctx, "createsPerPerson", { key: person });
  await rateLimiter.limit(ctx, "createsDaily");
}

// #region create
export const create = mutation({
  args: {
    expiry: v.union(v.literal(5), v.literal(10)),
    callsHome: v.boolean(),
    /** One of the caller's reserved IPs (its row id): pins the create to it. */
    reservedIp: v.optional(v.string()),
  },
  returns: v.string(),
  handler: async (ctx, { expiry, callsHome, reservedIp }) => {
    const person = await signedIn(ctx);
    await throttle(ctx, person);
    const live = (await rowsOf(ctx, person, "server")).filter((r) =>
      LIVE.has(r.status),
    );
    if (live.length >= MAX_LIVE_SERVERS) refuse("YOUR_LIMIT", YOUR_LIMIT);
    if (reservedIp !== undefined) {
      const ip = await owns(ctx, person, reservedIp);
      if (ip.kind !== "reservedIp") refuse("NOT_YOURS", NOT_YOURS);
      // An IP in its last minutes is about to be deleted by ipExpiry, with
      // any server holding it: it takes no new server.
      if (ip.createdAt + IP_LIFETIME_MS - IP_LAST_MINUTES_MS <= Date.now()) {
        refuse("EXPIRING", IP_EXPIRING);
      }
    }
    // Checked before anything is spent: a refusal costs no shared budget.
    await checkCreates(ctx, person);
    const id = await fleet.createServer(ctx, {
      region: REGION,
      name: `${tagOf(person)}-${await nextSerial(ctx, person)}`,
      tenant: person,
      bootParams: { callsHome },
      expiresAt: Date.now() + expiry * 60_000,
      firewalls: ["web"],
      keySets: ["demo"],
      ...(reservedIp === undefined ? {} : { reservedIp }),
    });
    // One create, whatever its failover attempts.
    await spendCreates(ctx, person);
    return id;
  },
});
// #endregion

// #region mine
/**
 * The caller's servers, newest first, each as its attempt chain: a region
 * create's first row, then its later attempts (`attemptOf` names the
 * first), in candidate order. A failed attempt shows inside its chain, not
 * as a server of its own. Every chain still live is listed, then the
 * newest finished ones.
 */
export const mine = query({
  args: {},
  returns: v.array(
    v.object({ id: v.string(), attempts: v.array(vResourceInfo) }),
  ),
  handler: async (ctx) => {
    const person = await signedIn(ctx);
    const rows = await rowsOf(ctx, person, "server");
    const chains = new Map<string, ResourceInfo[]>();
    for (const row of rows.map(scrubbed)) {
      const head = row.attemptOf ?? row.id;
      chains.set(head, [...(chains.get(head) ?? []), row]);
    }
    const all = [...chains.entries()]
      .map(([id, attempts]) => ({
        id,
        attempts: attempts.sort(
          (a, b) => (a.attempt?.index ?? 0) - (b.attempt?.index ?? 0),
        ),
      }))
      .sort(
        (a, b) =>
          (b.attempts[0]?.createdAt ?? 0) - (a.attempts[0]?.createdAt ?? 0),
      );
    // Every chain still live (it counts against the limit, so its buttons
    // must show), then the newest finished ones, 12 in all at most.
    const live = (c: (typeof all)[number]) =>
      c.attempts.some((a) => LIVE.has(a.status));
    const finished = all.filter((c) => !live(c));
    const shown = new Set([
      ...all.filter(live),
      ...finished.slice(0, Math.max(0, 12 - all.filter(live).length)),
    ]);
    return all.filter((c) => shown.has(c));
  },
});
// #endregion

export const power = mutation({
  args: {
    id: v.string(),
    action: v.union(v.literal("on"), v.literal("off"), v.literal("reboot")),
  },
  returns: v.null(),
  handler: async (ctx, { id, action }) => {
    const person = await signedIn(ctx);
    await throttle(ctx, person);
    await owns(ctx, person, id);
    await fleet.power(ctx, id, action);
    return null;
  },
});

export const remove = mutation({
  args: { id: v.string() },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const person = await signedIn(ctx);
    await throttle(ctx, person);
    await owns(ctx, person, id);
    await fleet.delete(ctx, id);
    return null;
  },
});
