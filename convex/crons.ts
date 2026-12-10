import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

// #region crons
const crons = cronJobs();

crons.interval("fleet tick", { minutes: 1 }, internal.jobs.tick, {});
crons.interval("fleet sweep", { minutes: 2 }, internal.jobs.sweep, {});
crons.interval("reserved IP expiry", { minutes: 1 }, internal.ipExpiry.run, {});
crons.interval("catalog sync", { hours: 1 }, internal.jobs.syncCatalog, {});
crons.interval(
  "simulated Hetzner janitor",
  { minutes: 10 },
  internal.fake.janitor.run,
  {},
);

crons.interval(
  "erase demo people older than 24 hours",
  { minutes: 5 },
  internal.retention.run,
  {},
);

export default crons;
// #endregion
