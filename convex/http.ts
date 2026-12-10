import { httpRouter } from "convex/server";
import { route } from "./fake/routes";
import { fleet } from "./fleet";

const http = httpRouter();

// #region booted
// A server calls this once it has booted, at the single-use URL its boot
// script was given.
http.route({
  path: "/fleet/booted",
  method: "POST",
  handler: fleet.bootedHandler(),
});
// #endregion

// #region fake-routes
// The simulated Hetzner, one route per method; the handler parses the
// key, the account and the path.
for (const method of ["GET", "POST", "PUT", "DELETE"] as const) {
  http.route({ pathPrefix: "/fake/", method, handler: route });
}
// #endregion

export default http;
