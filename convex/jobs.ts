import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { catalogFleet } from "./catalog";
import { fleet } from "./fleet";

/** How long a `sweeps` row is kept (the component keeps its own runs). */
const SWEEPS_KEPT_MS = 60 * 60 * 1000;

// #region jobs
/**
 * Each minute: resolve `unknown` rows by token, retry stuck deletes, and
 * purge ended rows and sweep history past their retention.
 */
export const tick = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await fleet.tick(ctx);
    return null;
  },
});

/**
 * Every 2 minutes, and from "Sweep now": a sweep of the simulated accounts
 * only (the real ones belong to `catalogFleet`, which is never swept). Its
 * run ids are kept for the findings list.
 */
export const sweep = internalMutation({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => await sweepAndRecord(ctx),
});

/** Starts a sweep and keeps its run ids; trims kept ids older than an hour. */
export async function sweepAndRecord(ctx: MutationCtx): Promise<string[]> {
  const runIds = await fleet.sweep(ctx);
  const now = Date.now();
  await ctx.db.insert("sweeps", { runIds, at: now });
  const old = await ctx.db
    .query("sweeps")
    .withIndex("by_at", (q) => q.lt("at", now - SWEEPS_KEPT_MS))
    .take(50);
  for (const r of old) await ctx.db.delete("sweeps", r._id);
  return runIds;
}

/**
 * Hourly: the real catalog, read-only, then, a few minutes later, the
 * simulated accounts', whose prices follow the real Hetzner catalog.
 */
export const syncCatalog = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await catalogFleet.syncCatalog(ctx);
    await ctx.scheduler.runAfter(
      5 * 60 * 1000,
      internal.jobs.syncSimulated,
      {},
    );
    return null;
  },
});

export const syncSimulated = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await fleet.syncCatalog(ctx);
    return null;
  },
});
// #endregion
