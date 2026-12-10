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
  ipv4Of,
  iso,
  type Json,
  LOCATIONS,
  labelsFrom,
  live,
  matchesSelector,
  nameTaken,
  notFound,
  ok,
  page,
  type Reply,
  setLabels,
  visitorTagOf,
} from "./hetzner";
import { statusOf } from "./servers";

/** A Primary IP as Hetzner's `primary_ip` object. */
export function primaryIpJson(row: Doc<"fakeResources">) {
  return {
    id: row.providerId,
    name: row.name,
    labels: row.labels,
    created: iso(row.createdAt),
    blocked: false,
    location: LOCATIONS.find((l) => l.name === row.location) ?? {
      name: row.location ?? "",
    },
    ip: row.ip ?? ipv4Of(row.providerId),
    dns_ptr: [],
    protection: { delete: false },
    type: "ipv4",
    auto_delete: row.autoDelete ?? false,
    assignee_type: "server",
    assignee_id: row.assignee ?? null,
  };
}

export async function primaryIps(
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
      const rows = (await allLive(ctx, account, "primary_ip")).filter((r) =>
        matchesSelector(r.labels, query.label_selector),
      );
      return page("primary_ips", rows.map(primaryIpJson), query);
    }
    if (method !== "POST") return notFound();
    const name = typeof body.name === "string" ? body.name : "";
    const location = typeof body.location === "string" ? body.location : "";
    if (name === "") return invalid("name is required");
    if (body.type !== "ipv4") return invalid("only ipv4 is simulated");
    if (!LOCATIONS.some((l) => l.name === location)) {
      return invalid(`unknown location ${JSON.stringify(location)}`);
    }
    if (await nameTaken(ctx, account, "primary_ip", name)) {
      return error(409, "uniqueness_error", "primary IP name is already used");
    }
    const visitorTag = visitorTagOf(name);
    const row = await insert(ctx, {
      account,
      kind: "primary_ip",
      name,
      labels: labelsFrom(body.labels),
      location,
      state: "created",
      autoDelete: body.auto_delete === true,
      createdAt: now,
      ...(visitorTag === undefined ? {} : { visitorTag }),
    });
    if (row === null) return FULL();
    await ctx.db.patch("fakeResources", row._id, {
      ip: ipv4Of(row.providerId),
    });
    const stored = (await ctx.db.get("fakeResources", row._id)) ?? row;
    return ok({ primary_ip: primaryIpJson(stored), action: null }, 201);
  }
  const n = Number(id);
  const row = /^\d+$/.test(id)
    ? await live(ctx, account, "primary_ip", n)
    : null;
  if (row === null) return notFound();
  const server =
    row.assignee === undefined
      ? null
      : await live(ctx, account, "server", row.assignee);
  if (sub === undefined) {
    if (method === "GET") return ok({ primary_ip: primaryIpJson(row) });
    if (method === "PUT") {
      if (body.labels !== undefined) {
        await setLabels(ctx, row, labelsFrom(body.labels));
      }
      if (typeof body.name === "string") {
        await ctx.db.patch("fakeResources", row._id, { name: body.name });
      }
      if (typeof body.auto_delete === "boolean") {
        await ctx.db.patch("fakeResources", row._id, {
          autoDelete: body.auto_delete,
        });
      }
      const after = (await ctx.db.get("fakeResources", row._id)) ?? row;
      return ok({ primary_ip: primaryIpJson(after) });
    }
    if (method === "DELETE") {
      // As Hetzner since 2026-05-01: an assigned IP must be unassigned
      // first, and unassigning needs its server off.
      if (server !== null) {
        return error(
          422,
          "must_be_unassigned",
          "the primary IP must be unassigned before it is deleted",
        );
      }
      await bury(ctx, row, now);
      return ok(null, 204);
    }
    return notFound();
  }
  if (sub === "actions" && method === "POST" && act === "unassign") {
    if (server !== null && statusOf(server, now) !== "off") {
      return error(
        422,
        "server_not_stopped",
        "the server must be off to unassign its primary IP",
      );
    }
    await ctx.db.patch("fakeResources", row._id, { assignee: undefined });
    return ok({
      action: action(
        n,
        "unassign_primary_ip",
        [{ id: n, type: "primary_ip" }],
        now,
      ),
    });
  }
  return notFound();
}
