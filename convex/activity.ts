import { v } from "convex/values";
import { query } from "./_generated/server";
import { signedIn } from "./guard";

/** The caller's latest 40 fleet events, newest first. */
export const mine = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id("activity"),
      type: v.string(),
      resource: v.optional(v.string()),
      detail: v.optional(v.string()),
      at: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const person = await signedIn(ctx);
    const rows = await ctx.db
      .query("activity")
      .withIndex("by_person", (q) => q.eq("person", person))
      .order("desc")
      .take(40);
    return rows.map((r) => ({
      id: r._id,
      type: r.type,
      resource: r.resource,
      detail: r.detail,
      at: r.at,
    }));
  },
});
