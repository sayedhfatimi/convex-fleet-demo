import type { ResourceInfo, ResourceStatus } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { IP_ACCOUNT, IP_LIFETIME_MS } from "./constants";
import { fleet } from "./fleet";

/** The most IPs one run looks at (they are at most 2 per person). */
const MAX_IPS = 50;

/** Every row of a kind and status in the IP account, oldest first. */
async function rowsIn(
  ctx: MutationCtx,
  kind: "server" | "reservedIp",
  status: ResourceStatus,
): Promise<ResourceInfo[]> {
  const out: ResourceInfo[] = [];
  let cursor: string | null = null;
  for (;;) {
    const { page, isDone, continueCursor } = await fleet.list(ctx, {
      account: IP_ACCOUNT,
      kind,
      status,
      paginationOpts: { numItems: 100, cursor },
    });
    out.push(...page);
    if (isDone) return out.reverse();
    cursor = continueCursor;
  }
}

/** A server status in which it still holds its reserved IP. */
const HOLDING: ResourceStatus[] = [
  "requested",
  "creating",
  "unknown",
  "created",
  "booted",
  "deleting",
];

// #region ip-expiry
/**
 * Every minute: each reserved IP older than 20 minutes is deleted, but
 * first every server holding it, since Hetzner refuses to delete a Primary
 * IP still assigned to a running server. The IP waits a run while its
 * server is still being deleted. The core has no `expiresAt` on reserved
 * IPs, so the demo expires its own.
 */
export const run = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const cutoff = Date.now() - IP_LIFETIME_MS;
    const old = (await rowsIn(ctx, "reservedIp", "created"))
      .filter((ip) => ip.createdAt <= cutoff)
      .slice(0, MAX_IPS);
    if (old.length === 0) return null;
    const holders: ResourceInfo[] = [];
    for (const status of HOLDING) {
      holders.push(...(await rowsIn(ctx, "server", status)));
    }
    for (const ip of old) {
      const servers = holders.filter((s) => s.reservedIp === ip.id);
      for (const server of servers) {
        if (server.status === "deleting") continue;
        try {
          await fleet.delete(ctx, server.id);
        } catch (e) {
          console.warn(`ipExpiry: server ${server.id} not deleted: ${e}`);
        }
      }
      if (servers.length > 0) continue;
      try {
        await fleet.delete(ctx, ip.id);
      } catch (e) {
        console.warn(`ipExpiry: IP ${ip.id} not deleted: ${e}`);
      }
    }
    return null;
  },
});
// #endregion
