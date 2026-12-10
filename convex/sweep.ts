import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { refuse } from "./errors";
import { signedIn, throttle } from "./guard";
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

// #region findings
/**
 * What the sweeps decided about the caller's own simulated resources,
 * newest first: from the caller's own sweep events (`onEvent` traces each
 * to its visitor), so the cost follows the caller's resources, not
 * everyone's.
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
    const rows = [];
    for (const type of ["sweepDeleted", "sweepReported"] as const) {
      rows.push(
        ...(await ctx.db
          .query("activity")
          .withIndex("by_person_type", (q) =>
            q.eq("person", person).eq("type", type),
          )
          .order("desc")
          .take(30)),
      );
    }
    const out = new Map<string, Record<string, string | number>>();
    for (const r of rows.sort((a, b) => b.at - a.at)) {
      if (r.sweep === undefined) continue;
      const key = `${r.sweep.account}/${r.sweep.kind}/${r.sweep.providerId}`;
      if (out.has(key)) continue; // the newest decision stands
      out.set(key, {
        providerId: r.sweep.providerId,
        account: r.sweep.account,
        kind: r.sweep.kind,
        name: r.sweep.name,
        action: r.type === "sweepDeleted" ? "deleted" : "reported",
        reason: r.sweep.reason ?? (r.type === "sweepDeleted" ? "orphan" : ""),
        at: r.at,
      });
    }
    return [...out.values()].slice(0, 30) as {
      providerId: string;
      account: string;
      kind: string;
      name: string;
      action: string;
      reason: string;
      at: number;
    }[];
  },
});
// #endregion
