import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  action,
  allLive,
  bury,
  error,
  FULL,
  insert,
  invalid,
  iso,
  type Json,
  labelsFrom,
  live,
  matchesSelector,
  nameTaken,
  notFound,
  ok,
  page,
  type Reply,
  setLabels,
} from "./hetzner";

async function appliedTo(
  ctx: MutationCtx,
  row: Doc<"fakeResources">,
): Promise<Doc<"fakeResources">[]> {
  return (await allLive(ctx, row.account, "server")).filter((s) =>
    (s.firewallIds ?? []).includes(row.providerId),
  );
}

/** A firewall as Hetzner's `firewall` object, given its account's live servers. */
function firewallJson(
  row: Doc<"fakeResources">,
  servers: Doc<"fakeResources">[],
) {
  return {
    id: row.providerId,
    name: row.name,
    labels: row.labels,
    created: iso(row.createdAt),
    rules: row.rules ?? [],
    applied_to: servers
      .filter((s) => (s.firewallIds ?? []).includes(row.providerId))
      .map((s) => ({ type: "server", server: { id: s.providerId } })),
  };
}

/** The server ids in an `apply_to` or `remove_from` list. */
function serverIds(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((r) => {
    const server = (r as Json)?.server as Json | undefined;
    return typeof server?.id === "number" ? [server.id] : [];
  });
}

export async function firewalls(
  ctx: MutationCtx,
  account: string,
  method: string,
  rest: string[],
  query: Record<string, string>,
  body: Json,
  now: number,
): Promise<Reply> {
  const [id, sub, act] = rest;
  if (id === undefined) {
    if (method === "GET") {
      const rows = (await allLive(ctx, account, "firewall")).filter((r) =>
        matchesSelector(r.labels, query.label_selector),
      );
      const servers = await allLive(ctx, account, "server");
      return page("firewalls", rows, query, (r) => firewallJson(r, servers));
    }
    if (method !== "POST") return notFound();
    const name = typeof body.name === "string" ? body.name : "";
    if (name === "") return invalid("name is required");
    if (await nameTaken(ctx, account, "firewall", name)) {
      return error(409, "uniqueness_error", "firewall name is already used");
    }
    const row = await insert(ctx, {
      account,
      kind: "firewall",
      name,
      labels: labelsFrom(body.labels),
      state: "created",
      rules: Array.isArray(body.rules) ? body.rules : [],
      createdAt: now,
    });
    if (row === null) return FULL();
    return ok(
      {
        firewall: firewallJson(row, await allLive(ctx, account, "server")),
        actions: [],
      },
      201,
    );
  }
  const n = Number(id);
  const row = /^\d+$/.test(id) ? await live(ctx, account, "firewall", n) : null;
  if (row === null) return notFound();
  if (sub === undefined) {
    if (method === "GET")
      return ok({
        firewall: firewallJson(row, await allLive(ctx, account, "server")),
      });
    if (method === "PUT") {
      if (body.labels !== undefined) {
        await setLabels(ctx, row, labelsFrom(body.labels));
      }
      if (typeof body.name === "string") {
        await ctx.db.patch("fakeResources", row._id, { name: body.name });
      }
      const after = (await ctx.db.get("fakeResources", row._id)) ?? row;
      return ok({
        firewall: firewallJson(after, await allLive(ctx, account, "server")),
      });
    }
    if (method === "DELETE") {
      if ((await appliedTo(ctx, row)).length > 0) {
        return error(422, "resource_in_use", "firewall is still applied");
      }
      await bury(ctx, row, now);
      return ok(null, 204);
    }
    return notFound();
  }
  if (sub !== "actions" || method !== "POST") return notFound();
  const ref = [{ id: n, type: "firewall" }];
  if (act === "set_rules") {
    await ctx.db.patch("fakeResources", row._id, {
      rules: Array.isArray(body.rules) ? body.rules : [],
    });
    return ok({ actions: [action(n, "set_firewall_rules", ref, now)] });
  }
  if (act === "apply_to_resources" || act === "remove_from_resources") {
    const apply = act === "apply_to_resources";
    for (const serverId of serverIds(
      apply ? body.apply_to : body.remove_from,
    )) {
      const server = await live(ctx, account, "server", serverId);
      if (server === null) return notFound();
      const ids = new Set(server.firewallIds ?? []);
      if (apply) ids.add(n);
      else ids.delete(n);
      await ctx.db.patch("fakeResources", server._id, {
        firewallIds: [...ids],
      });
    }
    return ok({
      actions: [
        action(n, apply ? "apply_firewall" : "remove_firewall", ref, now),
      ],
    });
  }
  return notFound();
}
