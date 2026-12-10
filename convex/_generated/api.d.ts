/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as activity from "../activity.js";
import type * as adopt from "../adopt.js";
import type * as auth from "../auth.js";
import type * as bootLine from "../bootLine.js";
import type * as bootScript from "../bootScript.js";
import type * as catalog from "../catalog.js";
import type * as catalogView from "../catalogView.js";
import type * as constants from "../constants.js";
import type * as crons from "../crons.js";
import type * as errors from "../errors.js";
import type * as events from "../events.js";
import type * as fake_boot from "../fake/boot.js";
import type * as fake_catalog from "../fake/catalog.js";
import type * as fake_firewalls from "../fake/firewalls.js";
import type * as fake_hetzner from "../fake/hetzner.js";
import type * as fake_ips from "../fake/ips.js";
import type * as fake_janitor from "../fake/janitor.js";
import type * as fake_keys from "../fake/keys.js";
import type * as fake_routes from "../fake/routes.js";
import type * as fake_servers from "../fake/servers.js";
import type * as fake_switches from "../fake/switches.js";
import type * as fleet from "../fleet.js";
import type * as guard from "../guard.js";
import type * as http from "../http.js";
import type * as ipExpiry from "../ipExpiry.js";
import type * as ips from "../ips.js";
import type * as jobs from "../jobs.js";
import type * as limits from "../limits.js";
import type * as plant from "../plant.js";
import type * as providerView from "../providerView.js";
import type * as retention from "../retention.js";
import type * as servers from "../servers.js";
import type * as sweep from "../sweep.js";
import type * as switches from "../switches.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  activity: typeof activity;
  adopt: typeof adopt;
  auth: typeof auth;
  bootLine: typeof bootLine;
  bootScript: typeof bootScript;
  catalog: typeof catalog;
  catalogView: typeof catalogView;
  constants: typeof constants;
  crons: typeof crons;
  errors: typeof errors;
  events: typeof events;
  "fake/boot": typeof fake_boot;
  "fake/catalog": typeof fake_catalog;
  "fake/firewalls": typeof fake_firewalls;
  "fake/hetzner": typeof fake_hetzner;
  "fake/ips": typeof fake_ips;
  "fake/janitor": typeof fake_janitor;
  "fake/keys": typeof fake_keys;
  "fake/routes": typeof fake_routes;
  "fake/servers": typeof fake_servers;
  "fake/switches": typeof fake_switches;
  fleet: typeof fleet;
  guard: typeof guard;
  http: typeof http;
  ipExpiry: typeof ipExpiry;
  ips: typeof ips;
  jobs: typeof jobs;
  limits: typeof limits;
  plant: typeof plant;
  providerView: typeof providerView;
  retention: typeof retention;
  servers: typeof servers;
  sweep: typeof sweep;
  switches: typeof switches;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  fleet: import("@sayedhfatimi/convex-fleet/_generated/component.js").ComponentApi<"fleet">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
