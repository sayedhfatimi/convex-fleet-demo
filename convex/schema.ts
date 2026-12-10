import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  /** One row per demo person; `serial` numbers their servers' and IPs' names. */
  users: defineTable({ createdAt: v.number(), serial: v.number() }).index(
    "by_createdAt",
    ["createdAt"],
  ),
});
