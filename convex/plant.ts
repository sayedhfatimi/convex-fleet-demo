import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { type MutationCtx, mutation } from "./_generated/server";
import { IMAGE, SIM_A, TYPE } from "./constants";
import { BUSY, DAILY_LIMIT, refuse, YOUR_DAILY_PLANTS } from "./errors";
import { insert, LABEL_FLEET, LABEL_TOKEN } from "./fake/hetzner";
import { signedIn, tagOf, throttle } from "./guard";
import { rateLimiter } from "./limits";
import { nextSerial } from "./servers";

type Planted = NonNullable<Doc<"fakeResources">["planted"]>;

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** A row token's shape: 16 lower-case letters and digits. */
function freshToken(): string {
  let out = "";
  for (let i = 0; i < 16; i++) {
    out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return out;
}

const NAMES: Record<Planted, string> = {
  leak: "leak",
  foreign: "other",
  unlabelled: "nolabel",
  existing: "legacy",
};

// #region plant
/**
 * Puts a server straight into the simulated Hetzner, with no row in the
 * register, as if something other than this app had made it:
 * - `leak`: this fleet's labels and a token no row holds (a create whose
 *   row was lost), which the sweep deletes once it is older than its grace;
 * - `foreign`: another fleet's labels, which the sweep reports and keeps;
 * - `unlabelled` and `existing`: no labels, reported and kept; an
 *   `existing` one can then be adopted.
 */
async function plant(ctx: MutationCtx, planted: Planted): Promise<string> {
  const person = await signedIn(ctx);
  await throttle(ctx, person);
  const mine = await rateLimiter.check(ctx, "plantsPerPerson", { key: person });
  const daily = await rateLimiter.check(ctx, "plantsDaily");
  if (!mine.ok) refuse("YOUR_DAILY_LIMIT", YOUR_DAILY_PLANTS);
  if (!daily.ok) refuse("DAILY_LIMIT", DAILY_LIMIT);
  const tag = tagOf(person);
  const labels: Record<string, string> =
    planted === "leak" || planted === "foreign"
      ? {
          [LABEL_FLEET]:
            planted === "leak" ? (process.env.FLEET_ID ?? "") : "otherfleet",
          [LABEL_TOKEN]: freshToken(),
        }
      : {};
  const row = await insert(ctx, {
    account: SIM_A,
    kind: "server",
    name: `${tag}-${NAMES[planted]}${await nextSerial(ctx, person)}`,
    labels,
    location: "fsn1",
    serverType: TYPE,
    image: IMAGE,
    state: "running",
    createdAt: Date.now(),
    visitorTag: tag,
    planted,
  });
  if (row === null) refuse("BUSY", BUSY);
  await rateLimiter.limit(ctx, "plantsPerPerson", { key: person });
  await rateLimiter.limit(ctx, "plantsDaily");
  return row.providerKey;
}
// #endregion

export const leak = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => await plant(ctx, "leak"),
});

export const foreign = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => await plant(ctx, "foreign"),
});

export const unlabelled = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => await plant(ctx, "unlabelled"),
});

export const existing = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => await plant(ctx, "existing"),
});
