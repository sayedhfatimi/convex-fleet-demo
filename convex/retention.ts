import type { ResourceInfo } from "@sayedhfatimi/convex-fleet";
import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { countOut } from "./fake/hetzner";
import { fleet } from "./fleet";
import { rateLimiter } from "./limits";
import { LIVE, rowsOf } from "./servers";

export const RETENTION_MS = 24 * 60 * 60 * 1000;
export const MAX_ROUNDS = 50;
const BATCH = 100;
/**
 * Past this age a person is erased even while a delete of theirs is still
 * stuck: the component keeps rechecking it slowly on its own.
 */
const GIVE_UP_MS = RETENTION_MS + 2 * 60 * 60 * 1000;

/**
 * Deletes the person's live rows through the component, servers before
 * reserved IPs (Hetzner refuses to delete a Primary IP still assigned to a
 * running server); whether any is still live, so the step waits a run.
 */
async function deleteLive(
  ctx: MutationCtx,
  person: Id<"users">,
): Promise<boolean> {
  const live = (rows: ResourceInfo[]) => rows.filter((r) => LIVE.has(r.status));
  const servers = live(await rowsOf(ctx, person, "server"));
  const ips = live(await rowsOf(ctx, person, "reservedIp"));
  const due = servers.length > 0 ? servers : ips;
  for (const row of due) {
    if (row.status === "deleting") continue;
    try {
      if (row.protected) await fleet.unprotect(ctx, row.id);
      await fleet.delete(ctx, row.id);
    } catch (e) {
      console.warn(`retention: ${row.kind} ${row.id} not deleted: ${e}`);
    }
  }
  return servers.length + ips.length > 0;
}

/**
 * One step towards erasing a person: their live servers, then their
 * reserved IPs, through the component; then their resources and switches
 * on the simulated Hetzner; then their activity; then their sessions,
 * username, limits and `users` row, which go together, last.
 */
async function erasePerson(
  ctx: MutationCtx,
  person: Doc<"users">,
): Promise<void> {
  const stillLive = await deleteLive(ctx, person._id);
  if (stillLive && Date.now() - person.createdAt < GIVE_UP_MS) return;

  if (person.tag !== undefined) {
    const tag = person.tag;
    const resources = await ctx.db
      .query("fakeResources")
      .withIndex("by_visitor", (q) => q.eq("visitorTag", tag))
      .take(BATCH);
    for (const r of resources) await ctx.db.delete("fakeResources", r._id);
    const live = resources.filter((r) => r.state !== "deleted").length;
    if (live > 0) await countOut(ctx, live);
    if (resources.length === BATCH) return;
    const switches = await ctx.db
      .query("fakeSwitches")
      .withIndex("by_visitor", (q) => q.eq("visitorTag", tag))
      .collect();
    for (const s of switches) await ctx.db.delete("fakeSwitches", s._id);
  }

  const activity = await ctx.db
    .query("activity")
    .withIndex("by_person", (q) => q.eq("person", person._id))
    .take(BATCH);
  for (const r of activity) await ctx.db.delete("activity", r._id);
  if (activity.length === BATCH) return;

  // Convex Auth deletes a session row only on sign-out, reuse detection or
  // revocation, never on expiry, so revoke them here.
  const sessions = await ctx.runQuery(components.auth.public.listSessions, {
    userId: person._id,
  });
  if (sessions.length > 0) {
    await ctx.runMutation(components.auth.public.revokeSessions, {
      sessionIds: sessions.map((s) => s.sessionId),
    });
  }
  await ctx.runMutation(components.authUsername.public.deleteUsername, {
    userId: person._id,
  });
  for (const limit of [
    "writes",
    "createsPerPerson",
    "plantsPerPerson",
  ] as const) {
    await rateLimiter.reset(ctx, limit, { key: person._id });
  }
  await ctx.db.delete("users", person._id);
}

/** Deletes one batch of activity rows older than `cutoff`; whether more are left. */
async function purgeActivity(
  ctx: MutationCtx,
  cutoff: number,
): Promise<boolean> {
  const old = await ctx.db
    .query("activity")
    .withIndex("by_at", (q) => q.lt("at", cutoff))
    .take(BATCH);
  for (const r of old) await ctx.db.delete("activity", r._id);
  return old.length === BATCH;
}

// #region retention
/**
 * Every 5 minutes: erases people older than 24 hours, one step per
 * mutation, rescheduling itself until nothing is left or `MAX_ROUNDS` is
 * reached; when nobody is due, purges activity older than 24 hours the
 * same way. A person whose step throws is skipped (`after` and `afterId`
 * move past them) so they cannot block the others; the next run retries.
 * The component's own finished rows and sweep records are purged by its
 * retention option (core change C2), which the demo needs before it is
 * public.
 */
export const run = internalMutation({
  args: {
    round: v.optional(v.number()),
    after: v.optional(v.number()),
    afterId: v.optional(v.id("users")),
  },
  returns: v.null(),
  handler: async (ctx, { round = 0, after, afterId }) => {
    if (round >= MAX_ROUNDS) return null;
    const cutoff = Date.now() - RETENTION_MS;
    const skipped = afterId ? await ctx.db.get("users", afterId) : null;
    let due: Doc<"users"> | null = null;
    for await (const u of ctx.db
      .query("users")
      .withIndex("by_createdAt", (q) =>
        q
          .gte("createdAt", after ?? Number.NEGATIVE_INFINITY)
          .lt("createdAt", cutoff),
      )) {
      if (
        skipped &&
        u.createdAt === skipped.createdAt &&
        u._creationTime <= skipped._creationTime
      ) {
        continue;
      }
      due = u;
      break;
    }
    let next: { after: number; afterId: Id<"users"> } | undefined =
      after === undefined || !afterId ? undefined : { after, afterId };
    if (!due) {
      if (await purgeActivity(ctx, cutoff)) {
        await ctx.scheduler.runAfter(0, internal.retention.run, {
          round: round + 1,
          ...next,
        });
      }
      return null;
    }
    try {
      const before = await ctx.db.get("users", due._id);
      await erasePerson(ctx, due);
      // Waiting on the person's deletes: move past them for this run.
      if (before !== null && (await ctx.db.get("users", due._id)) !== null) {
        next = { after: due.createdAt, afterId: due._id };
      }
    } catch (e) {
      const code =
        e instanceof ConvexError && typeof e.data?.code === "string"
          ? e.data.code
          : "ERROR";
      console.warn(`retention: skipped person ${due._id}: ${code}`);
      next = { after: due.createdAt, afterId: due._id };
    }
    await ctx.scheduler.runAfter(0, internal.retention.run, {
      round: round + 1,
      ...next,
    });
    return null;
  },
});
// #endregion
