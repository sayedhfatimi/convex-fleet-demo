import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { MAX_LIVE_SERVERS, SIM_A } from "./constants";
import { NOT_YOURS, refuse, YOUR_LIMIT } from "./errors";
import { byProviderKey } from "./fake/hetzner";
import { fleet } from "./fleet";
import { owns, signedIn, tagOf, throttle } from "./guard";
import { LIVE, rowsOf } from "./servers";

// #region adopt
/**
 * Brings one of the caller's planted "existing" servers into the register
 * without replacing it: its row is `adopted` and `protected`, and the
 * component puts this fleet's labels on it in place. Returns the
 * adoption's run id.
 */
export const existing = mutation({
  args: { providerId: v.string() },
  returns: v.string(),
  handler: async (ctx, { providerId }) => {
    const person = await signedIn(ctx);
    await throttle(ctx, person);
    const planted = await byProviderKey(ctx, SIM_A, "server", providerId);
    if (
      planted === null ||
      planted.state === "deleted" ||
      planted.planted !== "existing" ||
      planted.visitorTag !== tagOf(person)
    ) {
      refuse("NOT_YOURS", NOT_YOURS);
    }
    // An adopted server is a live server of the caller's: it counts.
    const live = (await rowsOf(ctx, person, "server")).filter((r) =>
      LIVE.has(r.status),
    );
    if (live.length >= MAX_LIVE_SERVERS) refuse("YOUR_LIMIT", YOUR_LIMIT);
    return await fleet.adopt(ctx, {
      account: SIM_A,
      kind: "server",
      match: { ids: [providerId] },
      tenant: person,
    });
  },
});
// #endregion

/** Lifts an adopted row's protection, so Delete can go ahead. */
export const unprotect = mutation({
  args: { id: v.string() },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const person = await signedIn(ctx);
    await throttle(ctx, person);
    await owns(ctx, person, id);
    await fleet.unprotect(ctx, id);
    return null;
  },
});
