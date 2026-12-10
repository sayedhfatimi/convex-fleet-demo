import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/** What the simulated Hetzner holds: its four kinds of resource. */
export const vFakeKind = v.union(
  v.literal("server"),
  v.literal("primary_ip"),
  v.literal("firewall"),
  v.literal("ssh_key"),
);

/** How a planted resource was put in place (not by the component). */
export const vPlanted = v.union(
  v.literal("leak"),
  v.literal("foreign"),
  v.literal("unlabelled"),
  v.literal("existing"),
);

export default defineSchema({
  /**
   * One row per demo person. `serial` numbers their servers' and IPs'
   * names; `tag` (`tagOf` their id) is how the simulated Hetzner knows
   * their resources, so a sweep event can be traced back to them.
   */
  users: defineTable({
    createdAt: v.number(),
    serial: v.number(),
    tag: v.optional(v.string()),
    /** The person's latest adoption run, while it may still be running. */
    adoptRun: v.optional(v.string()),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_tag", ["tag"]),

  /** What a person sees in Activity: the fleet's events about their resources. */
  activity: defineTable({
    person: v.id("users"),
    type: v.string(),
    /** The row the event is about, as the person holds it (a chain's first id). */
    resource: v.optional(v.string()),
    detail: v.optional(v.string()),
    /** A sweep's decision about one provider resource, for the findings list. */
    sweep: v.optional(
      v.object({
        account: v.string(),
        kind: v.string(),
        providerId: v.string(),
        name: v.string(),
        reason: v.optional(v.string()),
      }),
    ),
    at: v.number(),
  })
    .index("by_person", ["person", "at"])
    .index("by_person_type", ["person", "type", "at"])
    .index("by_person_provider", ["person", "sweep.providerId"])
    .index("by_at", ["at"]),

  /** The run ids of each sweep `fleet.sweep` started, for the findings list. */
  sweeps: defineTable({ runIds: v.array(v.string()), at: v.number() }).index(
    "by_at",
    ["at"],
  ),

  /**
   * The simulated Hetzner's resources, per simulated account. A deleted one
   * stays as a tombstone (`state: "deleted"`, `deletedAt`), answered as a
   * 404 by every route, so a sweep finding or an event can still be mapped
   * to its visitor until the janitor drops it.
   */
  fakeResources: defineTable({
    account: v.string(),
    kind: vFakeKind,
    providerId: v.number(),
    /**
     * The provider id as the component reports it (a string), for mapping a
     * sweep finding, an event or an adoption back to this row.
     */
    providerKey: v.string(),
    name: v.string(),
    labels: v.record(v.string(), v.string()),
    /** The `convex-fleet/token` label, copied out for its index. */
    token: v.optional(v.string()),
    location: v.optional(v.string()),
    serverType: v.optional(v.string()),
    image: v.optional(v.string()),
    /** Servers: `initializing` (then running), `running`, `off`; any: `deleted`. */
    state: v.string(),
    ip: v.optional(v.string()),
    firewallIds: v.optional(v.array(v.number())),
    sshKeyIds: v.optional(v.array(v.number())),
    /** A Primary IP's server. */
    assignee: v.optional(v.number()),
    autoDelete: v.optional(v.boolean()),
    publicKey: v.optional(v.string()),
    fingerprint: v.optional(v.string()),
    rules: v.optional(v.any()),
    createdAt: v.number(),
    deletedAt: v.optional(v.number()),
    /** The visitor it belongs to: their tag, from its name or its planting. */
    visitorTag: v.optional(v.string()),
    planted: v.optional(vPlanted),
  })
    .index("by_account_kind_providerId", ["account", "kind", "providerId"])
    .index("by_account_kind_key", ["account", "kind", "providerKey"])
    .index("by_account_kind_name", ["account", "kind", "name"])
    .index("by_token", ["token"])
    .index("by_visitor", ["visitorTag", "createdAt"])
    .index("by_createdAt", ["createdAt"])
    .index("by_deletedAt", ["deletedAt"]),

  /** A visitor's own switches on the simulated Hetzner. */
  fakeSwitches: defineTable({
    visitorTag: v.string(),
    outOfStock: v.array(v.string()),
    loseNext: v.boolean(),
  }).index("by_visitor", ["visitorTag"]),

  /** One row: the next provider id and how many resources are live. */
  fakeMeta: defineTable({ nextId: v.number(), live: v.number() }),
});
