import {
  type AccountDecl,
  type CredentialPurpose,
  credentialsArgs,
  type EnvCredentialsMap,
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
 * their catalog with no token). An account with none of its variables
 * set is left out, so the demo runs locally with no secret at all. One with
 * only some set is declared, so its catalog sync fails loudly
 * (CREDENTIALS; the handle's error names the unset variables) instead of
 * the account dropping out of the catalog unseen.
 */
const VARIABLES = {
  hetzner: { token: "HETZNER_CATALOG_TOKEN" },
  digitalocean: { token: "DO_CATALOG_TOKEN" },
  aws: {
    accessKeyId: "AWS_CATALOG_ACCESS_KEY_ID",
    secretAccessKey: "AWS_CATALOG_SECRET_ACCESS_KEY",
  },
} satisfies EnvCredentialsMap;

/** Whether any of the account's variables is set: it is declared. */
const anySet = (account: keyof typeof VARIABLES) =>
  Object.values(VARIABLES[account]).some(set);

/** Whether every one of the account's variables is set: it is configured. */
const allSet = (account: keyof typeof VARIABLES) =>
  Object.values(VARIABLES[account]).every(set);

const AWS: AccountDecl = {
  id: "aws",
  provider: "aws",
  catalog: {
    types: ["t3.*", "t4g.*", "c7i.*", "m7i.*"],
    locations: ["us-east-1", "eu-west-1", "eu-central-1", "ap-southeast-1"],
  },
};

export const catalogAccounts = (): AccountDecl[] => [
  ...(anySet("hetzner")
    ? [{ id: "hetzner", provider: "hetzner" } satisfies AccountDecl]
    : []),
  { id: "vultr", provider: "vultr" },
  { id: "linode", provider: "linode" },
  ...(anySet("digitalocean")
    ? [{ id: "digitalocean", provider: "digitalocean" } satisfies AccountDecl]
    : []),
  ...(anySet("aws") ? [AWS] : []),
];
const accounts = catalogAccounts();

export const catalogFleet = new Fleet(components.fleet, {
  fleetId: process.env.FLEET_ID ?? "",
  accounts,
  // Catalog, and quota, purposes only: anything else throws, so the
  // component refuses with CREDENTIALS.
  credentials: { query: internal.catalog.credentials },
  bootUrlBase: `${SITE}/fleet/booted`,
});
// #endregion

/**
 * The only purposes the catalog sync asks for (read on the component at
 * 0.4.0, unchanged at 0.5.0 and 0.6.0: `catalog` for locations, types, prices and base images,
 * `quota` for limits).
 */
export const CATALOG_PURPOSES: ReadonlySet<CredentialPurpose> = new Set([
  "catalog",
  "quota",
]);

const fromEnv = envCredentials(VARIABLES, { fleetId: "FLEET_ID" });

/** The two public catalogs need no token: a placeholder goes with each call. */
const PUBLIC = new Set(["vultr", "linode"]);

/**
 * Whether the page shows the account as configured: a public catalog, or
 * every one of its variables set. A half-set account is declared, so its
 * sync fails loudly in the logs, but it is not configured.
 */
export const catalogConfigured = (account: string): boolean =>
  PUBLIC.has(account) ||
  (Object.hasOwn(VARIABLES, account) &&
    allSet(account as keyof typeof VARIABLES));

// #region catalog-credentials
/**
 * `null` means an account has no credentials on this deployment (it is
 * skipped quietly), so it is answered for every purpose or for none: a
 * purpose other than the catalog's throws, and the component refuses it
 * with CREDENTIALS. An unset `FLEET_ID` throws; another one gets `null`.
 */
export const credentials = internalQuery({
  args: credentialsArgs,
  returns: v.union(
    v.object({ token: v.string() }),
    v.object({
      accessKeyId: v.string(),
      secretAccessKey: v.string(),
      sessionToken: v.optional(v.string()),
    }),
    // GCP's two shapes: `envCredentials` can return them, though this
    // demo maps no GCP account.
    v.object({
      serviceAccountKey: v.string(),
      projectId: v.optional(v.string()),
    }),
    v.object({ accessToken: v.string(), projectId: v.string() }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const own = process.env.FLEET_ID;
    if (!own) throw new Error("FLEET_ID is not set");
    if (args.fleetId !== own) return null;
    const found = PUBLIC.has(args.account)
      ? { token: "public" }
      : await fromEnv(ctx, args);
    if (found === null) return null;
    if (!CATALOG_PURPOSES.has(args.purpose)) {
      throw new Error(
        `the catalog fleet serves only the catalog and quota purposes, not ${args.purpose}`,
      );
    }
    return found;
  },
});
// #endregion
