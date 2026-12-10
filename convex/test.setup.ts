/// <reference types="vite/client" />

import { registerPassword } from "@convex-dev/auth/components/password/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import type { CatalogType } from "@sayedhfatimi/convex-fleet";
import {
  createFakeAdapter,
  type FakeAdapter,
  registerAdapter,
  register as registerFleet,
} from "@sayedhfatimi/convex-fleet/test";
import { convexTest } from "convex-test";
import { vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { TYPE } from "./constants";
import { fleet } from "./fleet";
import schema from "./schema";

export const modules = import.meta.glob("./**/*.ts");

const LOCATIONS = ["fsn1", "nbg1", "hel1"];

/** The shipped fake's catalog, shaped as the simulated Hetzner's. */
const TYPES: CatalogType[] = [
  {
    type: TYPE,
    cpus: 2,
    memoryMb: 4096,
    diskGb: 80,
    arch: "x86",
    family: "Shared vCPU",
    locations: LOCATIONS.map((code) => ({
      code,
      available: true,
      hourly: "0.0100",
      monthly: "6.0000",
    })),
    currency: "EUR",
    pricesComplete: true,
  },
];

const backend = () => convexTest(schema, modules);
export type Demo = ReturnType<typeof backend>;

/**
 * A convex-test backend with every mounted component registered, and the
 * shipped fake provider standing in for Hetzner, with Hetzner's own
 * capabilities: in tests, the component's Hetzner calls go to the fake.
 */
export function setup(): { t: Demo; fake: FakeAdapter } {
  const t = backend();
  registerCore(t);
  registerUsername(t);
  registerPassword(t);
  registerFleet(t, "fleet");
  registerRateLimiter(t);
  const fake = createFakeAdapter({
    provider: "hetzner",
    capabilities: fleet.capabilities("hetzner"),
    catalog: {
      locations: LOCATIONS.map((code) => ({ code, bootScript: true })),
      types: TYPES,
    },
  });
  registerAdapter("hetzner", fake);
  return { t, fake };
}

function randomString(n: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(
    bytes,
    (b) => "abcdefghijklmnopqrstuvwxyz234567"[b % 32],
  ).join("");
}

/** Sign up for real through Convex Auth; returns the user id and a caller. */
export async function signUp(t: Demo) {
  const result = await t.mutation(api.auth.signUpWithUsernamePassword, {
    username: `p-${randomString(16)}`,
    password: randomString(32),
  });
  if (result.status !== "complete") {
    throw new Error(`sign-up failed: ${JSON.stringify(result)}`);
  }
  const id = result.tokens.userId as Id<"users">;
  const as = t.withIdentity(sessionIdentity(result.tokens));
  return { id, as, tokens: result.tokens };
}

/**
 * Runs every scheduled function to the end, the component's Workpools
 * included. Needs `vi.useFakeTimers()`.
 */
export async function drain(t: Demo): Promise<void> {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

type ScheduledRow = { state: { kind: string }; scheduledTime: number };

type InComponent = {
  runInComponent<T>(
    path: string,
    fn: (ctx: {
      db: {
        system: {
          query(table: string): { collect(): Promise<ScheduledRow[]> };
        };
      };
    }) => Promise<T>,
  ): Promise<T>;
};

/** The fleet component, its six Workpools and their batch workers. */
const COMPONENTS = ["fleet"].concat(
  ...["hetzner", "aws", "vultr", "linode", "digitalocean", "callbacks"].map(
    (pool) => [`fleet/${pool}`, `fleet/${pool}/batchWorker`],
  ),
);

/**
 * Runs, in time order, the scheduled work due within `windowMs` (default
 * 30 s: creates, events and the pools' retries), moving the fake clock to
 * each in turn. Unlike `drain`, later work (a boot deadline, an expiry)
 * stays scheduled. Needs `vi.useFakeTimers()`.
 */
export async function settle(t: Demo, windowMs = 30_000): Promise<void> {
  const until = Date.now() + windowMs;
  const inComponent = (t as unknown as InComponent).runInComponent.bind(t);
  for (let i = 0; i < 10_000; i++) {
    await t.finishInProgressScheduledFunctions();
    const lists = [
      (await t.run((ctx) =>
        ctx.db.system.query("_scheduled_functions").collect(),
      )) as unknown as ScheduledRow[],
    ];
    for (const path of COMPONENTS) {
      lists.push(
        await inComponent(path, (ctx) =>
          ctx.db.system.query("_scheduled_functions").collect(),
        ),
      );
    }
    const due = lists
      .flat()
      .filter((f) => f.state.kind === "pending")
      .map((f) => f.scheduledTime);
    const next = due.length ? Math.min(...due) : undefined;
    if (next === undefined || next > until) return;
    vi.advanceTimersByTime(Math.max(0, next - Date.now()));
  }
  throw new Error("settle: scheduled work never ran out");
}
