import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { switchesOf } from "./fake/switches";
import { signedIn, tagOf, throttle } from "./guard";

const vLocation = v.union(
  v.literal("fsn1"),
  v.literal("nbg1"),
  v.literal("hel1"),
);

// #region switches
/** The caller's own switches on the simulated Hetzner (nobody else's stock). */
export const set = mutation({
  args: {
    outOfStock: v.optional(v.array(vLocation)),
    loseNext: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, { outOfStock, loseNext }) => {
    const person = await signedIn(ctx);
    await throttle(ctx, person);
    const visitorTag = tagOf(person);
    const now = await switchesOf(ctx, visitorTag);
    const next = {
      outOfStock: [...new Set(outOfStock ?? now.outOfStock)],
      loseNext: loseNext ?? now.loseNext,
    };
    if (now.id === undefined) {
      await ctx.db.insert("fakeSwitches", { visitorTag, ...next });
    } else {
      await ctx.db.patch("fakeSwitches", now.id, next);
    }
    return null;
  },
});
// #endregion

export const mine = query({
  args: {},
  returns: v.object({ outOfStock: v.array(v.string()), loseNext: v.boolean() }),
  handler: async (ctx) => {
    const person = await signedIn(ctx);
    const { outOfStock, loseNext } = await switchesOf(ctx, tagOf(person));
    return { outOfStock, loseNext };
  },
});
