import { httpRouter } from "convex/server";
import { route } from "./fake/routes";

const http = httpRouter();

// #region fake-routes
// The simulated Hetzner, one route per method; the handler parses the
// key, the account and the path.
for (const method of ["GET", "POST", "PUT", "DELETE"] as const) {
  http.route({ pathPrefix: "/fake/", method, handler: route });
}
// #endregion

export default http;
