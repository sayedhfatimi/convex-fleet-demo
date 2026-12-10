import { v } from "convex/values";
import { query } from "./_generated/server";
import { statusOf } from "./fake/servers";
import { signedIn, tagOf } from "./guard";
import { vFakeKind, vPlanted } from "./schema";

// #region provider-view
/**
 * What the simulated Hetzner holds for the caller, as the provider sees it:
 * their servers, reserved IPs and planted resources, with each one's labels
 * (the fleet id and the row's token, where the component put them).
 */
export const mine = query({
  args: {},
  returns: v.array(
    v.object({
      account: v.string(),
      kind: vFakeKind,
      providerId: v.number(),
      name: v.string(),
      labels: v.record(v.string(), v.string()),
      location: v.optional(v.string()),
      status: v.string(),
      ip: v.optional(v.string()),
      assignee: v.optional(v.number()),
      planted: v.optional(vPlanted),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const person = await signedIn(ctx);
    const now = Date.now();
    const rows = await ctx.db
      .query("fakeResources")
      .withIndex("by_visitor", (q) => q.eq("visitorTag", tagOf(person)))
      .order("desc")
      .take(60);
    return rows
      .filter((r) => r.state !== "deleted")
      .map((r) => ({
        account: r.account,
        kind: r.kind,
        providerId: r.providerId,
        name: r.name,
        labels: r.labels,
        location: r.location,
        status: r.kind === "server" ? statusOf(r, now) : r.state,
        ip: r.ip,
        assignee: r.assignee,
        planted: r.planted,
        createdAt: r.createdAt,
      }));
  },
});
// #endregion
