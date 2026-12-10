import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, type MutationCtx } from "../_generated/server";

const BOOT_TOKEN = "[A-Za-z0-9_-]{43}";
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The deployment's own booted URL in a boot script, or `null`: only a URL
 * on `${CONVEX_SITE_URL}/fleet/booted?t=<token>` counts, so the simulated
 * Hetzner never calls anywhere else.
 */
export function bootedUrlIn(userData: string): string | null {
  const site = process.env.CONVEX_SITE_URL;
  if (!site) return null;
  const re = new RegExp(
    `${escapeRegExp(`${site}/fleet/booted?t=`)}${BOOT_TOKEN}(?![A-Za-z0-9_-])`,
  );
  return re.exec(userData)?.[0] ?? null;
}

/**
 * As cloud-init would: one POST to the booted URL 5 to 20 seconds after the
 * create. The script itself is never stored; the URL lives only in this
 * scheduled job's args, and its token is single-use, spent by the POST.
 */
export async function scheduleBoot(
  ctx: MutationCtx,
  userData: unknown,
): Promise<void> {
  if (typeof userData !== "string") return;
  const url = bootedUrlIn(userData);
  if (url === null) return;
  const delay = 5000 + Math.floor(Math.random() * 15_000);
  await ctx.scheduler.runAfter(delay, internal.fake.boot.post, { url });
}

export const post = internalAction({
  args: { url: v.string() },
  returns: v.null(),
  handler: async (_ctx, { url }) => {
    // Checked again here: nothing but the deployment's own booted URL.
    if (bootedUrlIn(url) !== url) return null;
    try {
      await fetch(url, { method: "POST" });
    } catch {
      // A server that can't call home stays `created`; its deadline shows it.
    }
    return null;
  },
});
