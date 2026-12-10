import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, type MutationCtx } from "../_generated/server";
import { parseBootLine } from "../bootLine";

/** The deployment's own booted URL: the only place the simulated Hetzner calls. */
function ownBootedUrl(): string | null {
  const site = process.env.CONVEX_SITE_URL;
  return site ? `${site}/fleet/booted` : null;
}

/**
 * The call home in a boot script, or `null`: only `bootLine`'s exact line,
 * and only to the deployment's own booted URL, so the simulated Hetzner
 * never calls anywhere else.
 */
export function callHomeIn(
  userData: string,
): { url: string; token: string } | null {
  const found = parseBootLine(userData);
  return found !== null && found.url === ownBootedUrl() ? found : null;
}

/**
 * As cloud-init would: one POST of the token to the booted URL, 5 to 20
 * seconds after the create. The script itself is never stored; the token
 * lives only in this scheduled job's args, and it is single-use, spent by
 * the POST.
 */
export async function scheduleBoot(
  ctx: MutationCtx,
  userData: unknown,
): Promise<void> {
  if (typeof userData !== "string") return;
  const call = callHomeIn(userData);
  if (call === null) return;
  const delay = 5000 + Math.floor(Math.random() * 15_000);
  await ctx.scheduler.runAfter(delay, internal.fake.boot.post, call);
}

export const post = internalAction({
  args: { url: v.string(), token: v.string() },
  returns: v.null(),
  handler: async (_ctx, { url, token }) => {
    // Checked again here: nothing but the deployment's own booted URL.
    if (url !== ownBootedUrl()) return null;
    try {
      await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
    } catch {
      // A server that can't call home stays `created`; its deadline shows it.
    }
    return null;
  },
});
