import { vResourceInfo } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { IP_ACCOUNT, IP_LOCATION, MAX_LIVE_IPS } from "./constants";
import { NOT_YOURS, refuse, YOUR_IP_LIMIT } from "./errors";
import { fleet } from "./fleet";
import { owns, signedIn, tagOf, throttle } from "./guard";
import {
  checkCreates,
  LIVE,
  nextSerial,
  rowsOf,
  scrubbed,
  spendCreates,
} from "./servers";

// #region create-ip
/**
 * A reserved IP for the caller, in the simulated account and location the
 * demo keeps them in. It outlives any server it is given to; the demo's
 * `ipExpiry` cron deletes it 20 minutes after it is made.
 */
export const create = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const person = await signedIn(ctx);
    await throttle(ctx, person);
    const live = (await rowsOf(ctx, person, "reservedIp")).filter((r) =>
      LIVE.has(r.status),
    );
    if (live.length >= MAX_LIVE_IPS) refuse("YOUR_LIMIT", YOUR_IP_LIMIT);
    await checkCreates(ctx, person);
    const id = await fleet.createReservedIp(ctx, {
      account: IP_ACCOUNT,
      location: IP_LOCATION,
      name: `${tagOf(person)}-ip${await nextSerial(ctx, person)}`,
      tenant: person,
    });
    await spendCreates(ctx, person);
    return id;
  },
});
// #endregion

/** The caller's reserved IPs, newest first. */
export const mine = query({
  args: {},
  returns: v.array(vResourceInfo),
  handler: async (ctx) => {
    const person = await signedIn(ctx);
    return (await rowsOf(ctx, person, "reservedIp")).slice(0, 10).map(scrubbed);
  },
});

/**
 * Deletes one of the caller's reserved IPs. While a server holds it the
 * component refuses (delete the server first).
 */
export const remove = mutation({
  args: { id: v.string() },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const person = await signedIn(ctx);
    await throttle(ctx, person);
    const info = await owns(ctx, person, id);
    if (info.kind !== "reservedIp") refuse("NOT_YOURS", NOT_YOURS);
    await fleet.delete(ctx, id);
    return null;
  },
});
