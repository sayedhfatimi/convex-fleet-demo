import { type FleetEvent, onEventArgs } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type QueryCtx } from "./_generated/server";
import type { Kind } from "./fake/hetzner";
import { fleet } from "./fleet";

/** The simulated Hetzner's kind for a component resource kind. */
const FAKE_KIND: Record<string, Kind | undefined> = {
  server: "server",
  reservedIp: "primary_ip",
  firewall: "firewall",
  sshKey: "ssh_key",
};

async function personByTag(
  ctx: QueryCtx,
  tag: string | undefined,
): Promise<Doc<"users"> | null> {
  if (tag === undefined) return null;
  const people = await ctx.db
    .query("users")
    .withIndex("by_tag", (q) => q.eq("tag", tag))
    .take(2);
  // Tags are unique from sign-up on; were two to share one, nobody gets it.
  return people.length === 1 ? (people[0] ?? null) : null;
}

/**
 * The person a row belongs to (its tenant, if that is a live person), and
 * the id they hold it by: a region create's first attempt.
 */
async function personOfRow(
  ctx: QueryCtx,
  id: string,
): Promise<{ person: Id<"users">; resource: string } | null> {
  const info = await fleet.get(ctx, id);
  const person = info?.tenant ? ctx.db.normalizeId("users", info.tenant) : null;
  if (info === null || person === null) return null;
  if ((await ctx.db.get("users", person)) === null) return null;
  return { person, resource: info.attemptOf ?? info.id };
}

/**
 * A provider resource's person, through the simulated Hetzner's own row
 * (its tombstone too, once deleted): the visitor tag it carries.
 */
async function personOfResource(
  ctx: QueryCtx,
  account: string,
  kind: string,
  providerId: string,
): Promise<Id<"users"> | null> {
  const fakeKind = FAKE_KIND[kind];
  const n = Number(providerId);
  if (fakeKind === undefined || !Number.isSafeInteger(n)) return null;
  const row = await ctx.db
    .query("fakeResources")
    .withIndex("by_account_kind_providerId", (q) =>
      q.eq("account", account).eq("kind", fakeKind).eq("providerId", n),
    )
    .unique();
  return (await personByTag(ctx, row?.visitorTag))?._id ?? null;
}

function describe(event: FleetEvent): string | undefined {
  switch (event.type) {
    case "status":
      return `${event.previous} → ${event.status}${event.failingOver ? " (failing over)" : ""}`;
    case "attachFailed":
    case "deleteRefused":
    case "deleteStuck":
      return event.reason;
    case "sweepDeleted":
      return `${event.kind} ${event.providerId} in ${event.account}`;
    case "sweepReported":
      return `${event.kind} ${event.providerId} in ${event.account}: ${event.reason}`;
    default:
      return undefined;
  }
}

// #region on-event
/**
 * The fleet's `onEvent`: each event about a person's resource becomes one
 * row of their activity. A row's event is traced through its tenant; a
 * sweep's, which may name only a provider id, through the visitor tag the
 * simulated Hetzner keeps. Events about nobody's resources are dropped.
 */
export const record = internalMutation({
  args: onEventArgs,
  returns: v.null(),
  handler: async (ctx, { event }) => {
    if (event.type === "catalogChanged") return null;
    let person: Id<"users"> | null = null;
    let resource: string | undefined;
    if (event.type === "sweepDeleted" || event.type === "sweepReported") {
      const row =
        event.id === undefined ? null : await personOfRow(ctx, event.id);
      person =
        row?.person ??
        (await personOfResource(
          ctx,
          event.account,
          event.kind,
          event.providerId,
        ));
      resource = row?.resource;
    } else {
      const row = await personOfRow(ctx, event.id);
      person = row?.person ?? null;
      resource = row?.resource;
    }
    if (person === null) return null;
    const detail = describe(event);
    await ctx.db.insert("activity", {
      person,
      type: event.type,
      ...(resource === undefined ? {} : { resource }),
      ...(detail === undefined ? {} : { detail }),
      at: Date.now(),
    });
    return null;
  },
});
// #endregion
