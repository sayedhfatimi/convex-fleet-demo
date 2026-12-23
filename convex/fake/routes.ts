/**
 * The simulated Hetzner's HTTP surface, under
 * `/fake/<FAKE_PROVIDER_KEY>/<account>/v1/...`: exactly the requests the
 * component's Hetzner adapter makes (read on the core at 3a51c0a, rechecked at 0.4.0, 0.5.0 and 0.6.0). A wrong
 * key, an unknown account or an unknown path answers 404.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { httpAction, internalMutation } from "../_generated/server";
import { fakeCatalog, SYSTEM_IMAGES, serverTypeJson } from "./catalog";
import { firewalls } from "./firewalls";
import {
  ACCOUNTS,
  type Json,
  LOCATIONS,
  notFound,
  ok,
  page,
  type Reply,
} from "./hetzner";
import { primaryIps } from "./ips";
import { sshKeys } from "./keys";
import { servers } from "./servers";

/** The account and the path after `/v1`, or `null` for anything else. */
export function parse(
  pathname: string,
  key: string | undefined,
): { account: string; path: string[] } | null {
  const parts = pathname.split("/");
  // ["", "fake", key, account, "v1", ...path]
  if (parts[1] !== "fake" || parts[4] !== "v1") return null;
  if (!key || parts[2] !== key) return null;
  const account = parts[3] ?? "";
  if (!(ACCOUNTS as readonly string[]).includes(account)) return null;
  return { account, path: parts.slice(5).filter((p) => p !== "") };
}

export const route = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const target = parse(url.pathname, process.env.FAKE_PROVIDER_KEY);
  if (target === null) return new Response(null, { status: 404 });
  let body: Json = {};
  if (request.method === "POST" || request.method === "PUT") {
    const text = await request.text();
    if (text.trim() !== "") {
      try {
        const parsed: unknown = JSON.parse(text);
        if (typeof parsed === "object" && parsed !== null)
          body = parsed as Json;
      } catch {
        return Response.json(
          { error: { code: "json_error", message: "invalid JSON" } },
          { status: 400 },
        );
      }
    }
  }
  const reply: Reply = await ctx.runMutation(internal.fake.routes.handle, {
    account: target.account,
    method: request.method,
    path: target.path,
    query: Object.fromEntries(url.searchParams),
    body,
  });
  if (reply.status === 204 || reply.body === null) {
    return new Response(null, { status: reply.status });
  }
  return Response.json(reply.body, { status: reply.status });
});

export const handle = internalMutation({
  args: {
    account: v.string(),
    method: v.string(),
    path: v.array(v.string()),
    query: v.record(v.string(), v.string()),
    body: v.any(),
  },
  returns: v.object({ status: v.number(), body: v.any() }),
  handler: async (ctx, { account, method, path, query, body }) => {
    const now = Date.now();
    const [collection, ...rest] = path;
    const b = (body ?? {}) as Json;
    switch (collection) {
      case "servers":
        return await servers(ctx, account, method, rest, query, b, now);
      case "primary_ips":
        return await primaryIps(ctx, account, method, rest, query, b, now);
      case "firewalls":
        return await firewalls(ctx, account, method, rest, query, b, now);
      case "ssh_keys":
        return await sshKeys(ctx, account, method, rest, query, b, now);
    }
    if (method !== "GET") return notFound();
    switch (collection) {
      case "images": {
        // No snapshots are ever made here; system images are stock.
        if (rest.length > 0) return notFound();
        const images =
          query.type === "system"
            ? SYSTEM_IMAGES.filter(
                (i) => query.name === undefined || i.name === query.name,
              )
            : [];
        return page("images", images, query);
      }
      case "locations":
        return rest.length > 0
          ? notFound()
          : page("locations", LOCATIONS, query);
      case "server_types": {
        if (rest.length > 0) return notFound();
        const { types } = await fakeCatalog(ctx);
        return page(
          "server_types",
          types.map((t, i) => serverTypeJson(t, i + 1)),
          query,
        );
      }
      case "pricing": {
        const { types, currency } = await fakeCatalog(ctx);
        return ok({
          pricing: {
            currency,
            vat_rate: "0.00",
            server_types: types.map((t, i) => ({
              id: i + 1,
              name: t.name,
              prices: serverTypeJson(t, i + 1).prices,
            })),
          },
        });
      }
    }
    return notFound();
  },
});
