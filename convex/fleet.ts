import { credentialsArgs, Fleet } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalQuery } from "./_generated/server";
import {
  DEMO_PUBLIC_KEY,
  IMAGE,
  REGION,
  SIM_A,
  SIM_B,
  TYPE,
} from "./constants";

// Set by Convex on every deployment (and by vitest.config.ts in tests).
const SITE = process.env.CONVEX_SITE_URL ?? "";
// Not a provider credential: it only keeps drive-by traffic off the
// simulated Hetzner's public routes. Unset, every fake route answers 404.
const FAKE = `${SITE}/fake/${process.env.FAKE_PROVIDER_KEY ?? ""}`;

// #region fleet
/**
 * The visitors' fleet: two simulated Hetzner accounts. The component runs
 * its real Hetzner adapter against them, but a simulated account's endpoint
 * is the demo's own simulated Hetzner (`convex/fake`), and its calls never
 * get credentials: the `credentials` handle below is never called for it.
 */
export const fleet = new Fleet(components.fleet, {
  fleetId: process.env.FLEET_ID ?? "",
  accounts: [
    {
      id: SIM_A,
      provider: "hetzner",
      simulated: true,
      endpoint: `${FAKE}/${SIM_A}/v1`,
    },
    {
      id: SIM_B,
      provider: "hetzner",
      simulated: true,
      endpoint: `${FAKE}/${SIM_B}/v1`,
    },
  ],
  // #region region
  regions: [
    {
      name: REGION,
      candidates: [
        { account: SIM_A, location: "fsn1", serverType: TYPE, image: IMAGE },
        { account: SIM_A, location: "nbg1", serverType: TYPE, image: IMAGE },
        { account: SIM_B, location: "hel1", serverType: TYPE, image: IMAGE },
      ],
    },
  ],
  // #endregion
  firewalls: [
    {
      name: "web",
      inbound: [
        { protocol: "tcp", ports: "443", sources: ["0.0.0.0/0", "::/0"] },
      ],
    },
  ],
  keySets: [{ name: "demo", publicKeys: [DEMO_PUBLIC_KEY] }],
  credentials: { query: internal.fleet.credentials },
  bootScript: { query: internal.bootScript.render },
  onEvent: internal.events.record,
  // A demo choice, not advice: the default grace is 1 hour. 1 minute is
  // safe here because every create writes its row before the provider call
  // and the sweep matches an `unknown` row by its token. The grace also
  // sets when `tick` gives an `unknown` row up as `failed`: after it, and
  // never sooner than 60 seconds.
  sweep: { grace: "1m" },
  bootDeadline: "2m",
  bootUrlBase: `${SITE}/fleet/booted`,
  // The shortest retention the component allows: deleted and failed rows
  // a day after they ended, sweep and adoption runs a day after they
  // finished. Sightings keep their own 7-day floor.
  retention: { rows: "1d", sweep: "1d" },
});
// #endregion

/**
 * Simulated accounts never call this (`simulated: true`): it throws, so a
 * call would show as a `CREDENTIALS` failure, never as a credential sent.
 */
export const credentials = internalQuery({
  args: credentialsArgs,
  returns: v.null(),
  handler: async () => {
    throw new Error("a simulated account asked for credentials");
  },
});
