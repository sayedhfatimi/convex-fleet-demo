import { type FleetEvent, onEventArgs } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { scrubKey } from "./errors";
import { byProviderKey, FAKE_KIND } from "./fake/hetzner";
import { fleet } from "./fleet";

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
): Promise<{ person: Id<"users">; name: string } | null> {
  const fakeKind = FAKE_KIND[kind];
  if (fakeKind === undefined) return null;
  const row = await byProviderKey(ctx, account, fakeKind, providerId);
  const person = (await personByTag(ctx, row?.visitorTag))?._id;
  return row && person ? { person, name: row.name } : null;
}

function describe(event: FleetEvent): string | undefined {
  return scrubKey(describeRaw(event));
}

function describeRaw(event: FleetEvent): string | undefined {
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

type SweepEvent = Extract<
  FleetEvent,
  { type: "sweepDeleted" } | { type: "sweepReported" }
>;

/**
 * A sweep's decision, as one activity row per resource: the sweep reports
 * a resource it keeps on every run, so a repeat updates the row it already
 * has instead of adding another.
 */
async function recordSweep(ctx: MutationCtx, event: SweepEvent) {
  const row = event.id === undefined ? null : await personOfRow(ctx, event.id);
  const fake = await personOfResource(
    ctx,
    event.account,
    event.kind,
    event.providerId,
  );
  const person = row?.person ?? fake?.person;
  if (person === undefined) return;
  const reason = event.type === "sweepReported" ? event.reason : undefined;
  const fields = {
    person,
    type: event.type,
    ...(row === null ? {} : { resource: row.resource }),
    detail: describe(event),
    sweep: {
      account: event.account,
      kind: event.kind,
      providerId: event.providerId,
      name: fake?.name ?? "",
      ...(reason === undefined ? {} : { reason: scrubKey(reason) }),
    },
    at: Date.now(),
  };
  if (event.type === "sweepReported") {
    const earlier = await ctx.db
      .query("activity")
      .withIndex("by_person_provider", (q) =>
        q.eq("person", person).eq("sweep.providerId", event.providerId),
      )
      .filter((q) => q.eq(q.field("type"), "sweepReported"))
      .first();
    if (earlier !== null && earlier.sweep?.account === event.account) {
      await ctx.db.patch("activity", earlier._id, fields);
      return;
    }
  }
  await ctx.db.insert("activity", fields);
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
    if (event.type === "sweepDeleted" || event.type === "sweepReported") {
      await recordSweep(ctx, event);
      return null;
    }
    const row = await personOfRow(ctx, event.id);
    if (row === null) return null;
    const detail = describe(event);
    await ctx.db.insert("activity", {
      person: row.person,
      type: event.type,
      resource: row.resource,
      ...(detail === undefined ? {} : { detail }),
      at: Date.now(),
    });
    return null;
  },
});
// #endregion
