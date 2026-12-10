import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { MAX_LIVE_SERVERS, SIM_A } from "./constants";
import {
  ADOPTING,
  ALREADY_ADOPTED,
  NOT_YOURS,
  refuse,
  YOUR_LIMIT,
} from "./errors";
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
    // One adoption at a time per person: its row lands a step later, so
    // until the run finishes it counts as a live server too.
    const user = await ctx.db.get("users", person);
    const last =
      user?.adoptRun === undefined
        ? null
        : await fleet.adoptReport(ctx, user.adoptRun);
    const pending = last !== null && last.finishedAt === undefined;
    if (pending) refuse("BUSY", ADOPTING);
    const servers = await rowsOf(ctx, person, "server");
    if (
      servers.some((r) => r.providerId === providerId && LIVE.has(r.status))
    ) {
      refuse("ADOPTED", ALREADY_ADOPTED);
    }
    // An adopted server is a live server of the caller's: it counts.
    const live = servers.filter((r) => LIVE.has(r.status));
    if (live.length >= MAX_LIVE_SERVERS) refuse("YOUR_LIMIT", YOUR_LIMIT);
    const runId = await fleet.adopt(ctx, {
      account: SIM_A,
      kind: "server",
      match: { ids: [providerId] },
      tenant: person,
    });
    await ctx.db.patch("users", person, { adoptRun: runId });
    return runId;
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
