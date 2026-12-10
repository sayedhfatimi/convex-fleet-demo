/// <reference types="vite/client" />
import { v } from "convex/values";
import { describe, expect, test } from "vitest";

/**
 * Fields only the server sets: identity, tenancy, where a resource goes,
 * its lifetime and its protection, and the fleet id.
 */
const FORBIDDEN_FIELDS = new Set([
  "tenant",
  "owner",
  "person",
  "userId",
  "account",
  "endpoint",
  "expiresAt",
  "protected",
  "fleetId",
]);

type Registered = { isPublic?: boolean; exportArgs?: () => string };

/** Every field name in an exported validator, nested objects included. */
function fieldNames(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const n of node) fieldNames(n, out);
  } else if (node && typeof node === "object") {
    const obj = node as Record<string, unknown>;
    if (obj.type === "object" && obj.value && typeof obj.value === "object") {
      for (const [name, field] of Object.entries(obj.value)) {
        out.push(name);
        fieldNames(field, out);
      }
    } else {
      for (const value of Object.values(obj)) fieldNames(value, out);
    }
  }
  return out;
}

const found = import.meta.glob<Record<string, unknown>>("./**/*.ts");
// Function modules only: not tests, test setup, generated code or configs.
const files = Object.entries(found).filter(
  ([path]) =>
    !/\.test\.ts$|test\.setup\.ts$|convex\.config\.ts$|auth\.config\.ts$|_generated\//.test(
      path,
    ),
);

async function publicFunctions() {
  const out: { name: string; args: string[] }[] = [];
  for (const [path, load] of files) {
    const mod = await load();
    for (const [name, fn] of Object.entries(mod)) {
      const reg = fn as Registered;
      if (reg?.isPublic !== true || typeof reg.exportArgs !== "function") {
        continue;
      }
      const exported = JSON.parse(reg.exportArgs());
      out.push({
        name: `${path.slice(2, -3)}.${name}`,
        // No args validator at all: anything could be passed, so it fails.
        args:
          exported?.type === "any"
            ? ["<no args validator>"]
            : fieldNames(exported),
      });
    }
  }
  return out;
}

describe("safety", () => {
  test("no public function takes a caller, tenant, account, lifetime or fleet field", async () => {
    const fns = await publicFunctions();
    const names = fns.map((f) => f.name);
    // Sanity: the scan really sees the app's public surface.
    expect(names).toEqual(
      expect.arrayContaining([
        "servers.create",
        "servers.mine",
        "servers.power",
        "servers.remove",
        "switches.set",
        "activity.mine",
        "providerView.mine",
        "auth.signUpWithUsernamePassword",
      ]),
    );
    for (const fn of fns) {
      const bad = fn.args.filter(
        (a) => FORBIDDEN_FIELDS.has(a) || a === "<no args validator>",
      );
      expect(bad, `${fn.name} takes ${bad.join(", ")}`).toEqual([]);
    }
  });

  test("the scan catches a forbidden field, nested too", () => {
    const validator = v.object({
      a: v.object({ tenant: v.string() }),
      b: v.string(),
    }) as unknown as { json: unknown };
    expect(fieldNames(validator.json)).toEqual(["a", "tenant", "b"]);
  });

  test("internal functions are not scanned as public", async () => {
    const names = (await publicFunctions()).map((f) => f.name);
    for (const internal of [
      "users.create",
      "fleet.credentials",
      "catalog.credentials",
      "events.record",
      "bootScript.render",
      "jobs.sweep",
      "fake/routes.handle",
    ]) {
      expect(names).not.toContain(internal);
    }
  });
});
