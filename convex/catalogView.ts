import type { CatalogTypeInfo } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import { type QueryCtx, query } from "./_generated/server";
import { catalogFleet } from "./catalog";

const vProvider = v.union(
  v.literal("hetzner"),
  v.literal("aws"),
  v.literal("vultr"),
  v.literal("linode"),
  v.literal("digitalocean"),
);

/** Each real account's id is its provider's name. */
const PROVIDERS = [
  "hetzner",
  "aws",
  "vultr",
  "linode",
  "digitalocean",
] as const;

/** Whether the catalog fleet declares the account (any of its variables is set). */
const configured = (provider: string) =>
  catalogFleet.options.accounts.some((a) => a.id === provider);

const latest = (rows: { syncedAt: number }[]) =>
  rows.reduce<number | null>((m, r) => Math.max(m ?? 0, r.syncedAt), null);

// #region catalog-view
/**
 * The live catalog, read from the component's own tables (no provider is
 * called here, and no sign-in is needed). Account limits are never
 * returned: they stay private.
 */
export const providers = query({
  args: {},
  returns: v.array(
    v.object({
      provider: v.string(),
      configured: v.boolean(),
      types: v.number(),
      locations: v.number(),
      syncedAt: v.union(v.number(), v.null()),
    }),
  ),
  handler: async (ctx) => {
    const out = [];
    for (const provider of PROVIDERS) {
      const view = await catalogFleet.catalog(ctx, { account: provider });
      out.push({
        provider,
        configured: configured(provider),
        types: view.types.length,
        locations: view.locations.length,
        syncedAt: latest([...view.types, ...view.locations]),
      });
    }
    return out;
  },
});

const vPrice = v.object({
  code: v.string(),
  available: v.union(v.boolean(), v.null()),
  hourly: v.optional(v.string()),
  monthly: v.optional(v.string()),
  deprecated: v.optional(v.number()),
});

export const types = query({
  args: { provider: vProvider },
  returns: v.object({
    locations: v.array(
      v.object({
        code: v.string(),
        city: v.optional(v.string()),
        country: v.optional(v.string()),
      }),
    ),
    types: v.array(
      v.object({
        type: v.string(),
        cpus: v.number(),
        memoryMb: v.number(),
        arch: v.string(),
        family: v.optional(v.string()),
        currency: v.string(),
        pricesComplete: v.boolean(),
        deprecated: v.optional(v.number()),
        locations: v.array(vPrice),
        syncedAt: v.number(),
      }),
    ),
    more: v.boolean(),
  }),
  handler: async (ctx: QueryCtx, { provider }) => {
    const view = await catalogFleet.catalog(ctx, { account: provider });
    return {
      locations: view.locations.map((l) => ({
        code: l.code,
        city: l.city,
        country: l.country,
      })),
      types: view.types.map((t: CatalogTypeInfo) => ({
        type: t.type,
        cpus: t.cpus,
        memoryMb: t.memoryMb,
        arch: t.arch,
        family: t.family,
        currency: t.currency,
        pricesComplete: t.pricesComplete,
        deprecated: t.deprecation?.unavailableAfter,
        locations: t.locations.map((l) => ({
          code: l.code,
          available: l.available,
          hourly: l.hourly,
          monthly: l.monthly,
          deprecated: l.deprecation?.unavailableAfter,
        })),
        syncedAt: t.syncedAt,
      })),
      more: view.more,
    };
  },
});
// #endregion
