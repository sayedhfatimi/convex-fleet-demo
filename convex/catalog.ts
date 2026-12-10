import {
  type AccountDecl,
  type CredentialPurpose,
  credentialsArgs,
  envCredentials,
  Fleet,
} from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalQuery } from "./_generated/server";

const SITE = process.env.CONVEX_SITE_URL ?? "";
const set = (name: string) => (process.env[name] ?? "") !== "";

// #region catalog-fleet
/**
 * The real accounts, used only by the hourly catalog sync, with read-only
 * tokens (Hetzner, DigitalOcean, AWS) or none (Vultr and Linode answer
 * their catalog with no token). An account whose variables aren't set is
 * left out, so the demo runs locally with no secret at all.
 */
const AWS: AccountDecl = {
  id: "aws",
  provider: "aws",
  catalog: {
    types: ["t3.*", "t4g.*", "c7i.*", "m7i.*"],
    locations: ["us-east-1", "eu-west-1", "eu-central-1", "ap-southeast-1"],
  },
};

const accounts: AccountDecl[] = [
  ...(set("HETZNER_CATALOG_TOKEN")
    ? [{ id: "hetzner", provider: "hetzner" } satisfies AccountDecl]
    : []),
  { id: "vultr", provider: "vultr" },
  { id: "linode", provider: "linode" },
  ...(set("DO_CATALOG_TOKEN")
    ? [{ id: "digitalocean", provider: "digitalocean" } satisfies AccountDecl]
    : []),
  ...(set("AWS_CATALOG_ACCESS_KEY_ID") && set("AWS_CATALOG_SECRET_ACCESS_KEY")
    ? [AWS]
    : []),
];

export const catalogFleet = new Fleet(components.fleet, {
  fleetId: process.env.FLEET_ID ?? "",
  accounts,
  // Catalog, and quota, purposes only: anything else gets `null`, so the
  // component refuses with CREDENTIALS.
  credentials: { query: internal.catalog.credentials },
  bootUrlBase: `${SITE}/fleet/booted`,
});
// #endregion

/**
 * The only purposes the catalog sync asks for (read on the component at
 * bedead9: `catalog` for locations, types, prices and base images,
 * `quota` for limits).
 */
export const CATALOG_PURPOSES: ReadonlySet<CredentialPurpose> = new Set([
  "catalog",
  "quota",
]);

const fromEnv = envCredentials(
  {
    hetzner: { token: "HETZNER_CATALOG_TOKEN" },
    digitalocean: { token: "DO_CATALOG_TOKEN" },
    aws: {
      accessKeyId: "AWS_CATALOG_ACCESS_KEY_ID",
      secretAccessKey: "AWS_CATALOG_SECRET_ACCESS_KEY",
    },
  },
  { fleetId: "FLEET_ID" },
);

/** The two public catalogs need no token: a placeholder goes with each call. */
const PUBLIC = new Set(["vultr", "linode"]);

// #region catalog-credentials
export const credentials = internalQuery({
  args: credentialsArgs,
  returns: v.union(
    v.object({ token: v.string() }),
    v.object({
      accessKeyId: v.string(),
      secretAccessKey: v.string(),
      sessionToken: v.optional(v.string()),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    if (!CATALOG_PURPOSES.has(args.purpose)) return null;
    const own = process.env.FLEET_ID;
    if (!own || args.fleetId !== own) return null;
    if (PUBLIC.has(args.account)) return { token: "public" };
    return await fromEnv(ctx, args);
  },
});
// #endregion
