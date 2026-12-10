import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { refuse } from "./errors";
import { byProviderKey, FAKE_KIND } from "./fake/hetzner";
import { fleet } from "./fleet";
import { signedIn, tagOf, throttle } from "./guard";
import { sweepAndRecord } from "./jobs";
import { rateLimiter } from "./limits";

const SWEPT_RECENTLY = "A sweep ran moments ago. Try again in 30 seconds.";

// #region sweep-now
/**
 * "Sweep now": the same sweep the cron runs every 2 minutes, of the
 * simulated accounts only. One at a time across the whole demo.
 */
export const now = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const person = await signedIn(ctx);
    await throttle(ctx, person);
    const { ok } = await rateLimiter.limit(ctx, "sweepNow");
    if (!ok) refuse("BUSY", SWEPT_RECENTLY);
    await sweepAndRecord(ctx);
    return null;
  },
});
// #endregion

/** How many recent sweeps the findings list reads. */
const SWEEPS_READ = 3;

// #region findings
/**
 * What the latest sweeps did with the caller's own simulated resources:
 * each finding whose provider id the simulated Hetzner maps to the
 * caller's tag (deleted ones too), newest decision first.
 */
export const findings = query({
  args: {},
  returns: v.array(
    v.object({
      providerId: v.string(),
      account: v.string(),
      kind: v.string(),
      name: v.string(),
      action: v.string(),
      reason: v.string(),
      at: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const person = await signedIn(ctx);
    const tag = tagOf(person);
    const sweeps = await ctx.db
      .query("sweeps")
      .withIndex("by_at")
      .order("desc")
      .take(SWEEPS_READ);
    const out = new Map<
      string,
      {
        providerId: string;
        account: string;
        kind: string;
        name: string;
        action: string;
        reason: string;
        at: number;
      }
    >();
    for (const sweep of sweeps) {
      for (const runId of sweep.runIds) {
        const report = await fleet.sweepReport(ctx, runId);
        const kind = report === null ? undefined : FAKE_KIND[report.kind];
        if (report === null || kind === undefined) continue;
        for (const f of report.findings) {
          const key = `${report.account}/${report.kind}/${f.providerId}`;
          if (out.has(key)) continue; // a newer sweep's decision stands
          const row = await byProviderKey(
            ctx,
            report.account,
            kind,
            f.providerId,
          );
          if (row?.visitorTag !== tag) continue;
          out.set(key, {
            providerId: f.providerId,
            account: report.account,
            kind: report.kind,
            name: row.name,
            action: f.action,
            reason: f.reason,
            at: f.at,
          });
        }
      }
    }
    return [...out.values()].sort((a, b) => b.at - a.at).slice(0, 30);
  },
});
// #endregion
