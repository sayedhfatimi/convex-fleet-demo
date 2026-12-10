import { getAuthUserId } from "@convex-dev/auth/server";
import type { ResourceInfo } from "@sayedhfatimi/convex-fleet";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { NOT_YOURS, refuse, SIGN_IN, TOO_FAST } from "./errors";
import { fleet } from "./fleet";
import { rateLimiter } from "./limits";

// #region signed-in
/**
 * The signed-in person's `users` id, from `ctx.auth` only (never from
 * arguments). Works in queries, mutations and actions.
 */
export async function signedIn(
  ctx: QueryCtx | ActionCtx,
): Promise<Id<"users">> {
  // Convex Auth types the ctx as a query's; an action's `runQuery` takes the
  // same call.
  const id = await getAuthUserId(ctx as QueryCtx);
  const known =
    id !== null &&
    ("db" in ctx
      ? (await ctx.db.get("users", id)) !== null
      : await ctx.runQuery(internal.users.exists, { id }));
  if (!known) refuse("UNAUTHENTICATED", SIGN_IN);
  return id;
}
// #endregion

/** Take one `writes` token for the person; refuse when they are out. */
export async function throttle(
  ctx: MutationCtx | ActionCtx,
  person: Id<"users">,
): Promise<void> {
  const { ok } = await rateLimiter.limit(ctx, "writes", { key: person });
  if (!ok) refuse("TOO_FAST", TOO_FAST);
}

/**
 * Six characters (`[a-z0-9]`) derived from a person's id. Every server and
 * reserved IP a person makes is named `<tag>-…`, and every resource they
 * plant carries it, so the simulated Hetzner can apply their switches and
 * show each person only their own resources.
 */
export function tagOf(person: string): string {
  // FNV-1a, 32 bits: stable and synchronous; a tag is a label, not a secret.
  let h = 0x811c9dc5;
  for (let i = 0; i < person.length; i++) {
    h ^= person.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).padStart(6, "0").slice(-6);
}

// #region owns
/**
 * The fleet's row, if `person` is its tenant; otherwise `NOT_YOURS`. A
 * malformed or unknown id reads as `null` and is refused the same way.
 */
export async function owns(
  ctx: QueryCtx | MutationCtx | ActionCtx,
  person: Id<"users">,
  id: string,
): Promise<ResourceInfo> {
  const info = await fleet.get(ctx, id);
  if (!info || info.tenant !== person) refuse("NOT_YOURS", NOT_YOURS);
  return info;
}
// #endregion
