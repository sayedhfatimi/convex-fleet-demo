import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** A visitor's switches, or the defaults (nothing out of stock, no lost answer). */
export async function switchesOf(
  ctx: QueryCtx,
  visitorTag: string | undefined,
): Promise<
  Pick<Doc<"fakeSwitches">, "outOfStock" | "loseNext"> & {
    id?: Doc<"fakeSwitches">["_id"];
  }
> {
  if (visitorTag === undefined) return { outOfStock: [], loseNext: false };
  const row = await ctx.db
    .query("fakeSwitches")
    .withIndex("by_visitor", (q) => q.eq("visitorTag", visitorTag))
    .unique();
  return row === null
    ? { outOfStock: [], loseNext: false }
    : { id: row._id, outOfStock: row.outOfStock, loseNext: row.loseNext };
}
