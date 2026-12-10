import { httpRouter } from "convex/server";
import { route } from "./fake/routes";
import { fleet } from "./fleet";

const http = httpRouter();

// #region booted
// A server POSTs its single-use token here once it has booted, in a JSON
// body (or as `Authorization: Bearer`), never in the URL.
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
