import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { countOut } from "./hetzner";

/** What the janitor drops is older than this. */
export const JANITOR_AGE_MS = 2 * 60 * 60 * 1000;
const BATCH = 200;

/**
 * Drops servers, Primary IPs and planted resources older than 2 hours, and
 * tombstones buried more than 2 hours ago, in batches, rescheduling itself
 * while more are due. It never drops a firewall or an SSH key the component
 * made: it materialises the declared `web` firewall and `demo` key set once
 * per account and reuses them for every later create.
 */
export const run = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const cutoff = Date.now() - JANITOR_AGE_MS;
    let dropped = 0;
    let liveDropped = 0;
    const tombstones = await ctx.db
      .query("fakeResources")
      .withIndex("by_deletedAt", (q) =>
        q.gte("deletedAt", 0).lt("deletedAt", cutoff),
      )
      .take(BATCH);
    for (const r of tombstones) {
      await ctx.db.delete("fakeResources", r._id);
      dropped++;
    }
    const old = await ctx.db
      .query("fakeResources")
      .withIndex("by_createdAt", (q) => q.lt("createdAt", cutoff))
      .filter((q) => q.neq(q.field("state"), "deleted"))
      .take(BATCH);
    for (const r of old) {
      if (r.state === "deleted") continue;
      const keep =
        (r.kind === "firewall" || r.kind === "ssh_key") &&
        r.planted === undefined;
      if (keep) continue;
      await ctx.db.delete("fakeResources", r._id);
      liveDropped++;
      dropped++;
    }
    if (liveDropped > 0) await countOut(ctx, liveDropped);
    if (tombstones.length === BATCH || old.length === BATCH) {
      if (dropped > 0) {
        await ctx.scheduler.runAfter(0, internal.fake.janitor.run, {});
      }
    }
    return null;
  },
});
