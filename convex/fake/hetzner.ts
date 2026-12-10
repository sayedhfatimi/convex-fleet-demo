/**
 * What every route of the simulated Hetzner shares: its replies and errors
 * in Hetzner's shapes (`{ error: { code, message } }`, as the recorded
 * fixtures of the Hetzner adapter show them), paging, ids and limits.
 */
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export type Reply = { status: number; body: unknown };
export type Json = Record<string, unknown>;

/** The simulated accounts the routes answer for. */
export const ACCOUNTS = ["sim-a", "sim-b"] as const;

/** The most live resources the simulated Hetzner holds, every account together. */
export const MAX_LIVE = 2000;

/** The locations it offers: the region's three. */
export const LOCATIONS = [
  {
    id: 1,
    name: "fsn1",
    description: "Falkenstein DC Park 1",
    country: "DE",
    city: "Falkenstein",
    latitude: 50.47612,
    longitude: 12.370071,
    network_zone: "eu-central",
  },
  {
    id: 2,
    name: "nbg1",
    description: "Nuremberg DC Park 1",
    country: "DE",
    city: "Nuremberg",
    latitude: 49.452102,
    longitude: 11.076665,
    network_zone: "eu-central",
  },
  {
    id: 3,
    name: "hel1",
    description: "Helsinki DC Park 1",
    country: "FI",
    city: "Helsinki",
    latitude: 60.169855,
    longitude: 24.938379,
    network_zone: "eu-central",
  },
];

export const LABEL_FLEET = "convex-fleet/fleet";
export const LABEL_TOKEN = "convex-fleet/token";

export const ok = (body: unknown, status = 200): Reply => ({ status, body });

export const error = (
  status: number,
  code: string,
  message: string,
): Reply => ({
  status,
  body: { error: { code, message, details: null } },
});

export const notFound = (): Reply =>
  error(404, "not_found", "the requested resource was not found");

export const invalid = (message: string): Reply =>
  error(422, "invalid_input", message);

export const iso = (ms: number) => new Date(ms).toISOString();

/** An action reply, as Hetzner's `action` object. */
export function action(
  id: number,
  command: string,
  resources: { id: number; type: string }[],
  now: number,
) {
  return {
    id,
    command,
    status: "success",
    progress: 100,
    started: iso(now),
    finished: iso(now),
    resources,
    error: null,
  };
}

/** A positive integer id from a path segment, or `null`. */
export function idIn(segment: string | undefined): number | null {
  if (segment === undefined || !/^[1-9]\d{0,15}$/.test(segment)) return null;
  const n = Number(segment);
  return Number.isSafeInteger(n) ? n : null;
}

/** A reserved address range (RFC 6598), never anyone's public address. */
export function ipv4Of(id: number): string {
  return `100.${64 + ((id >> 16) & 63)}.${(id >> 8) & 255}.${id & 255}`;
}

/**
 * The visitor a resource the component made belongs to: the demo names
 * every server `<tag>-<n>` and every reserved IP `<tag>-ip<n>`, and the
 * adapter appends its carrier to the name.
 */
export function visitorTagOf(name: string): string | undefined {
  return /^([a-z0-9]{6})-/.exec(name)?.[1];
}

/**
 * One page of `items`, with Hetzner's `meta.pagination`; `render` maps
 * only the page's own items.
 */
export function page<T>(
  key: string,
  items: T[],
  query: Record<string, string>,
  render: (item: T) => unknown = (item) => item,
): Reply {
  const per = Math.min(Math.max(Number(query.per_page) || 25, 1), 50);
  const n = Math.max(Number(query.page) || 1, 1);
  const last = Math.max(Math.ceil(items.length / per), 1);
  return ok({
    [key]: items.slice((n - 1) * per, n * per).map(render),
    meta: {
      pagination: {
        page: n,
        per_page: per,
        previous_page: n > 1 ? n - 1 : null,
        next_page: n < last ? n + 1 : null,
        last_page: last,
        total_entries: items.length,
      },
    },
  });
}

/**
 * Whether a resource matches a `label_selector` of `key==value` (or
 * `key=value`) terms, comma-separated, as the adapter sends it.
 */
export function matchesSelector(
  labels: Record<string, string>,
  selector: string | undefined,
): boolean {
  if (selector === undefined || selector === "") return true;
  return selector.split(",").every((term) => {
    const m = /^([^=!]+)==?(.*)$/.exec(term.trim());
    if (!m) return false;
    return labels[m[1] as string] === m[2];
  });
}

/** Labels as stored: string values only. */
export function labelsFrom(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof v !== "object" || v === null || Array.isArray(v)) return out;
  for (const [k, value] of Object.entries(v)) {
    if (typeof value === "string") out[k] = value;
  }
  return out;
}

export type Kind = Doc<"fakeResources">["kind"];

/** A live resource of an account and kind by provider id; tombstones are `null`. */
export async function live(
  ctx: QueryCtx,
  account: string,
  kind: Kind,
  providerId: number,
): Promise<Doc<"fakeResources"> | null> {
  const row = await ctx.db
    .query("fakeResources")
    .withIndex("by_account_kind_providerId", (q) =>
      q.eq("account", account).eq("kind", kind).eq("providerId", providerId),
    )
    .unique();
  return row === null || row.state === "deleted" ? null : row;
}

/** Every live resource of an account and kind, oldest id first. */
export async function allLive(
  ctx: QueryCtx,
  account: string,
  kind: Kind,
): Promise<Doc<"fakeResources">[]> {
  const rows = await ctx.db
    .query("fakeResources")
    .withIndex("by_account_kind_providerId", (q) =>
      q.eq("account", account).eq("kind", kind),
    )
    .collect();
  return rows.filter((r) => r.state !== "deleted");
}

async function meta(ctx: MutationCtx): Promise<Doc<"fakeMeta">> {
  const row = await ctx.db.query("fakeMeta").first();
  if (row !== null) return row;
  const id = await ctx.db.insert("fakeMeta", { nextId: 1, live: 0 });
  return (await ctx.db.get("fakeMeta", id)) as Doc<"fakeMeta">;
}

/** Whether a name is taken by a live resource of the kind in the account. */
export async function nameTaken(
  ctx: QueryCtx,
  account: string,
  kind: Kind,
  name: string,
): Promise<boolean> {
  const rows = await ctx.db
    .query("fakeResources")
    .withIndex("by_account_kind_name", (q) =>
      q.eq("account", account).eq("kind", kind).eq("name", name),
    )
    .collect();
  return rows.some((r) => r.state !== "deleted");
}

export const FULL = (): Reply =>
  error(
    403,
    "resource_limit_exceeded",
    "the simulated provider is full: try again later",
  );

/**
 * Inserts a live resource with the next provider id, or `null` when the
 * simulated Hetzner already holds `MAX_LIVE` live resources.
 */
export async function insert(
  ctx: MutationCtx,
  fields: Omit<
    Doc<"fakeResources">,
    "_id" | "_creationTime" | "providerId" | "providerKey" | "token"
  >,
): Promise<Doc<"fakeResources"> | null> {
  const m = await meta(ctx);
  if (m.live >= MAX_LIVE) return null;
  const providerId = m.nextId;
  await ctx.db.patch("fakeMeta", m._id, {
    nextId: providerId + 1,
    live: m.live + 1,
  });
  const token = fields.labels[LABEL_TOKEN];
  const id = await ctx.db.insert("fakeResources", {
    ...fields,
    providerId,
    providerKey: String(providerId),
    ...(token === undefined ? {} : { token }),
  });
  return (await ctx.db.get("fakeResources", id)) as Doc<"fakeResources">;
}

/** Makes a resource a tombstone, and counts it out of the live total. */
export async function bury(
  ctx: MutationCtx,
  row: Doc<"fakeResources">,
  now: number,
): Promise<void> {
  if (row.state === "deleted") return;
  await ctx.db.patch("fakeResources", row._id, {
    state: "deleted",
    deletedAt: now,
  });
  await countOut(ctx, 1);
}

/** Lowers the live total by `n` (a resource buried or dropped while live). */
export async function countOut(ctx: MutationCtx, n: number): Promise<void> {
  const m = await meta(ctx);
  await ctx.db.patch("fakeMeta", m._id, { live: Math.max(0, m.live - n) });
}

/** Replaces a resource's labels (and its token index). */
export async function setLabels(
  ctx: MutationCtx,
  row: Doc<"fakeResources">,
  labels: Record<string, string>,
): Promise<void> {
  await ctx.db.patch("fakeResources", row._id, {
    labels,
    token: labels[LABEL_TOKEN],
  });
}

/**
 * The simulated Hetzner's row for a provider id as the component reports
 * it, tombstones included, or `null`.
 */
export async function byProviderKey(
  ctx: QueryCtx,
  account: string,
  kind: Kind,
  providerKey: string,
): Promise<Doc<"fakeResources"> | null> {
  return await ctx.db
    .query("fakeResources")
    .withIndex("by_account_kind_key", (q) =>
      q.eq("account", account).eq("kind", kind).eq("providerKey", providerKey),
    )
    .first();
}

/** The simulated Hetzner's kind for a component resource kind (no images). */
export const FAKE_KIND: Record<string, Kind | undefined> = {
  server: "server",
  reservedIp: "primary_ip",
  firewall: "firewall",
  sshKey: "ssh_key",
};
