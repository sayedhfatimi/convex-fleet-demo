import adoptSource from "../convex/adopt.ts?raw";
import authSource from "../convex/auth.ts?raw";
import bootScriptSource from "../convex/bootScript.ts?raw";
import catalogSource from "../convex/catalog.ts?raw";
import catalogViewSource from "../convex/catalogView.ts?raw";
import cronsSource from "../convex/crons.ts?raw";
import eventsSource from "../convex/events.ts?raw";
import fleetSource from "../convex/fleet.ts?raw";
import guardSource from "../convex/guard.ts?raw";
import httpSource from "../convex/http.ts?raw";
import ipExpirySource from "../convex/ipExpiry.ts?raw";
import ipsSource from "../convex/ips.ts?raw";
import jobsSource from "../convex/jobs.ts?raw";
import limitsSource from "../convex/limits.ts?raw";
import plantSource from "../convex/plant.ts?raw";
import providerViewSource from "../convex/providerView.ts?raw";
import serversSource from "../convex/servers.ts?raw";
import sweepSource from "../convex/sweep.ts?raw";
import switchesSource from "../convex/switches.ts?raw";

export type Region = { file: string; source: string; region: string };

/** The code the page shows: excerpts of the real files the deployment runs. */
export const REGIONS: Region[] = [
  { file: "convex/catalog.ts", source: catalogSource, region: "catalog-fleet" },
  {
    file: "convex/catalogView.ts",
    source: catalogViewSource,
    region: "catalog-view",
  },
  {
    file: "convex/catalog.ts",
    source: catalogSource,
    region: "catalog-credentials",
  },
  { file: "convex/auth.ts", source: authSource, region: "signup" },
  { file: "convex/guard.ts", source: guardSource, region: "signed-in" },
  { file: "convex/limits.ts", source: limitsSource, region: "limits" },
  { file: "convex/servers.ts", source: serversSource, region: "create" },
  { file: "convex/servers.ts", source: serversSource, region: "mine" },
  { file: "convex/fleet.ts", source: fleetSource, region: "fleet" },
  { file: "convex/fleet.ts", source: fleetSource, region: "region" },
  {
    file: "convex/providerView.ts",
    source: providerViewSource,
    region: "provider-view",
  },
  { file: "convex/http.ts", source: httpSource, region: "fake-routes" },
  { file: "convex/switches.ts", source: switchesSource, region: "switches" },
  { file: "convex/jobs.ts", source: jobsSource, region: "jobs" },
  { file: "convex/crons.ts", source: cronsSource, region: "crons" },
  {
    file: "convex/bootScript.ts",
    source: bootScriptSource,
    region: "boot-script",
  },
  { file: "convex/http.ts", source: httpSource, region: "booted" },
  { file: "convex/ips.ts", source: ipsSource, region: "create-ip" },
  { file: "convex/ipExpiry.ts", source: ipExpirySource, region: "ip-expiry" },
  { file: "convex/plant.ts", source: plantSource, region: "plant" },
  { file: "convex/sweep.ts", source: sweepSource, region: "sweep-now" },
  { file: "convex/sweep.ts", source: sweepSource, region: "findings" },
  { file: "convex/adopt.ts", source: adoptSource, region: "adopt" },
  { file: "convex/guard.ts", source: guardSource, region: "owns" },
  { file: "convex/events.ts", source: eventsSource, region: "on-event" },
];

/** The entries for the named regions, in the order given. */
export const regionsNamed = (...names: string[]): Region[] =>
  names.map((name) => {
    const found = REGIONS.find((r) => r.region === name);
    if (!found) throw new Error(`region ${name} not found`);
    return found;
  });
