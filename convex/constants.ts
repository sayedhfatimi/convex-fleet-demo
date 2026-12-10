/** The declared region every visitor's servers go to. */
export const REGION = "europe";

/**
 * A cheap shared Hetzner type and a stock image, as the real Hetzner API
 * names them (both in its recorded fixtures). The simulated Hetzner answers
 * for them like the real one.
 */
export const TYPE = "cpx22";
export const IMAGE = "ubuntu-24.04";

/** The simulated accounts, and where the visitor's reserved IPs go. */
export const SIM_A = "sim-a";
export const SIM_B = "sim-b";
export const IP_ACCOUNT = SIM_A;
export const IP_LOCATION = "fsn1";

/** The expiry choices a server offers, in minutes after it is created. */
export const EXPIRY_CHOICES = [5, 10] as const;

/** How many of each a person may hold live at once. */
export const MAX_LIVE_SERVERS = 3;
export const MAX_LIVE_IPS = 2;

/** A reserved IP lives this long; the demo's `ipExpiry` cron deletes it. */
export const IP_LIFETIME_MS = 20 * 60 * 1000;

/** In its last minutes a reserved IP takes no new server. */
export const IP_LAST_MINUTES_MS = 2 * 60 * 1000;

/**
 * The demo key set's one public key. Its private half was never kept: the
 * key is here only so the declared key set is real, and no server is ever
 * reachable with it.
 */
export const DEMO_PUBLIC_KEY =
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAID8hZ84+P87Y8BJGMuqaoJsybjobe4rfMV9j6GqO24xc convex-fleet-demo (no private key kept)";
