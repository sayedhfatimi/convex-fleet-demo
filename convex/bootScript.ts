import { bootScriptArgs } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import { internalQuery } from "./_generated/server";

// #region boot-script
/**
 * A server's boot script, rendered inside the component's create action
 * just before the provider call, and never stored. Nothing a visitor types
 * reaches it: only `params.callsHome`, a boolean the demo sets. The line
 * that calls the booted URL is written only when it is true, so a server
 * that "never calls home" has no URL in its script at all.
 */
export const render = internalQuery({
  args: bootScriptArgs,
  returns: v.string(),
  handler: async (_ctx, { bootedUrl, params }) => {
    const lines = [
      "#cloud-config",
      "# convex-fleet demo: a simulated server; nothing here really runs.",
      "runcmd:",
      "  - [sh, -c, 'echo ready > /run/demo-ready']",
    ];
    if (params.callsHome === true) {
      // Once, when cloud-init reaches this line: the server has booted.
      lines.push(`  - [curl, -fsS, -X, POST, "${bootedUrl}"]`);
    }
    return `${lines.join("\n")}\n`;
  },
});
// #endregion
