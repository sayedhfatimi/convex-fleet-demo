import { bootScriptArgs } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import { internalQuery } from "./_generated/server";
import { bootLine } from "./bootLine";

// #region boot-script
/**
 * A server's boot script, rendered inside the component's create action
 * just before the provider call, and never stored. Nothing a visitor types
 * reaches it: only `params.callsHome`, a boolean the demo sets. The line
 * that calls the booted URL is written only when it is true, so a server
 * that "never calls home" has neither the URL nor the token in its script.
 * Without a `bootUrlBase` the core passes both as null; there is nothing to
 * call then, so no line either.
 */
export const render = internalQuery({
  args: bootScriptArgs,
  returns: v.string(),
  handler: async (_ctx, { bootedUrl, bootToken, params }) => {
    const lines = [
      "#cloud-config",
      "# convex-fleet demo: a simulated server; nothing here really runs.",
      "runcmd:",
      "  - [sh, -c, 'echo ready > /run/demo-ready']",
    ];
    if (params.callsHome === true && bootedUrl !== null && bootToken !== null) {
      // Once, when cloud-init reaches this line: the server has booted.
      // The token goes in the body, never in the URL.
      lines.push(bootLine(bootedUrl, bootToken));
    }
    return `${lines.join("\n")}\n`;
  },
});
// #endregion
