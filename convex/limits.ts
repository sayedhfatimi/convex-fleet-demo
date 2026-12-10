import { RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

// #region limits
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  // Global: sign-ups.
  signUpBurst: {
    kind: "token bucket",
    rate: 1,
    period: 3 * SECOND,
    capacity: 10,
  },
  signUpDaily: { kind: "fixed window", rate: 1000, period: DAY, start: 0 },
  // Per person: every public mutation except sign-up.
  writes: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 10 },
  // Per person, then global: creates (a region create counts once, however
  // many candidates it tries).
  createsPerPerson: { kind: "fixed window", rate: 30, period: DAY, start: 0 },
  createsDaily: { kind: "fixed window", rate: 3000, period: DAY, start: 0 },
  // Per person, then global: resources put straight into the simulated
  // Hetzner (leaks, other fleets', unlabelled, "existing").
  plantsPerPerson: { kind: "fixed window", rate: 20, period: DAY, start: 0 },
  plantsDaily: { kind: "fixed window", rate: 1000, period: DAY, start: 0 },
  // Global: "Sweep now".
  sweepNow: {
    kind: "token bucket",
    rate: 1,
    period: 30 * SECOND,
    capacity: 1,
  },
});
// #endregion
