import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { scheduleBoot } from "./boot";
import { fakeCatalog, SYSTEM_IMAGES, serverTypeJson } from "./catalog";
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
import { switchesOf } from "./switches";

/** A new server boots for this long before it reads as running. */
export const BOOT_MS = 3000;

/** A server's state as Hetzner reports it now. */
export function statusOf(row: Doc<"fakeResources">, now: number): string {
  if (row.state === "initializing" && now - row.createdAt >= BOOT_MS) {
    return "running";
  }
  return row.state;
}

/**
 * What rendering servers needs, read once per request: the catalog's
 * types, and each assigned Primary IP by its server.
 */
export type View = {
  types: Awaited<ReturnType<typeof fakeCatalog>>["types"];
  ipByServer: Map<number, Doc<"fakeResources">>;
};

export async function view(ctx: QueryCtx, account: string): Promise<View> {
  const { types } = await fakeCatalog(ctx);
  const ipByServer = new Map<number, Doc<"fakeResources">>();
  for (const ip of await allLive(ctx, account, "primary_ip")) {
    if (ip.assignee !== undefined) ipByServer.set(ip.assignee, ip);
  }
  return { types, ipByServer };
}

/** A server as Hetzner's `server` object. */
export function serverJson(view: View, row: Doc<"fakeResources">, now: number) {
  const type = view.types.find((t) => t.name === row.serverType);
  const location = LOCATIONS.find((l) => l.name === row.location);
  // Its Primary IP's address, if one is assigned, else its own.
  const assigned = view.ipByServer.get(row.providerId);
  const ip = assigned
    ? { id: assigned.providerId, address: assigned.ip ?? "" }
    : { id: null, address: row.ip ?? ipv4Of(row.providerId) };
  return {
    id: row.providerId,
    name: row.name,
    status: statusOf(row, now),
    created: iso(row.createdAt),
    public_net: {
      ipv4: { id: ip.id, ip: ip.address, blocked: false, dns_ptr: "" },
      ipv6: {
        ip: `2001:db8:${row.providerId.toString(16)}::/64`,
        blocked: false,
        dns_ptr: [],
      },
      floating_ips: [],
      firewalls: (row.firewallIds ?? []).map((id) => ({
        id,
        status: "applied",
      })),
    },
    private_net: [],
    server_type: type
      ? serverTypeJson(type, 1)
      : { id: 1, name: row.serverType ?? "" },
    location: location ?? { name: row.location ?? "" },
    image: { name: row.image ?? null, type: "system" },
    labels: row.labels,
    protection: { delete: false, rebuild: false },
    rescue_enabled: false,
    locked: false,
    backup_window: null,
    primary_disk_size: type?.disk ?? 0,
  };
}

const POWER: Record<string, { state: string; command: string }> = {
  poweron: { state: "running", command: "start_server" },
  shutdown: { state: "off", command: "shutdown_server" },
  poweroff: { state: "off", command: "stop_server" },
  reboot: { state: "running", command: "reboot_server" },
};

async function create(
  ctx: MutationCtx,
  account: string,
  body: Json,
  now: number,
): Promise<Reply> {
  const name = typeof body.name === "string" ? body.name : "";
  const location = typeof body.location === "string" ? body.location : "";
  const serverType =
    typeof body.server_type === "string" ? body.server_type : "";
  const image = typeof body.image === "string" ? body.image : "";
  if (name === "") return invalid("name is required");
  if (!LOCATIONS.some((l) => l.name === location)) {
    return invalid(`unknown location ${JSON.stringify(location)}`);
  }
  const { types } = await fakeCatalog(ctx);
  const type = types.find((t) => t.name === serverType);
  const at = type?.locations.find((l) => l.code === location);
  if (!at) {
    return invalid(`server type ${serverType} is not offered in ${location}`);
  }
  if (!SYSTEM_IMAGES.some((i) => i.name === image || String(i.id) === image)) {
    return invalid(`unknown image ${JSON.stringify(image)}`);
  }
  const visitorTag = visitorTagOf(name);
  const switches = await switchesOf(ctx, visitorTag);
  if (switches.outOfStock.includes(location) || !at.available) {
    return error(
      412,
      "resource_unavailable",
      `${serverType} is not available for order in ${location}`,
    );
  }
  if (await nameTaken(ctx, account, "server", name)) {
    return error(409, "uniqueness_error", "server name is already used");
  }
  const publicNet =
    typeof body.public_net === "object" && body.public_net !== null
      ? (body.public_net as Json)
      : {};
  let primaryIp: Doc<"fakeResources"> | null = null;
  if (typeof publicNet.ipv4 === "number") {
    primaryIp = await live(ctx, account, "primary_ip", publicNet.ipv4);
    if (primaryIp === null) return invalid("primary IP not found");
    if (primaryIp.location !== location) {
      return error(422, "invalid_input", "primary IP is in another location");
    }
    if (primaryIp.assignee !== undefined) {
      return error(409, "conflict", "primary IP is already assigned");
    }
  }
  const ids = (key: string) =>
    Array.isArray(body[key])
      ? (body[key] as unknown[]).flatMap((x) =>
          typeof x === "number"
            ? [x]
            : typeof x === "object" &&
                x !== null &&
                typeof (x as Json).firewall === "number"
              ? [(x as Json).firewall as number]
              : [],
        )
      : [];
  const row = await insert(ctx, {
    account,
    kind: "server",
    name,
    labels: labelsFrom(body.labels),
    location,
    serverType,
    image,
    state: "initializing",
    firewallIds: ids("firewalls"),
    sshKeyIds: ids("ssh_keys"),
    createdAt: now,
    ...(visitorTag === undefined ? {} : { visitorTag }),
  });
  if (row === null) return FULL();
  if (primaryIp !== null) {
    await ctx.db.patch("fakeResources", primaryIp._id, {
      assignee: row.providerId,
    });
  }
  await scheduleBoot(ctx, body.user_data);
  if (switches.loseNext && switches.id !== undefined) {
    // The server is made; the answer is lost on the way back.
    await ctx.db.patch("fakeSwitches", switches.id, { loseNext: false });
    return error(503, "unavailable", "the service is temporarily unavailable");
  }
  return ok(
    {
      server: serverJson(await view(ctx, account), row, now),
      action: action(row.providerId, "create_server", [], now),
      next_actions: [],
      root_password: null,
    },
    201,
  );
}

/** Deletes a server; its Primary IP (never auto-deleted here) is unassigned. */
export async function deleteServer(
  ctx: MutationCtx,
  row: Doc<"fakeResources">,
  now: number,
): Promise<void> {
  for (const ip of await allLive(ctx, row.account, "primary_ip")) {
    if (ip.assignee === row.providerId) {
      await ctx.db.patch("fakeResources", ip._id, { assignee: undefined });
    }
  }
  await bury(ctx, row, now);
}

export async function servers(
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
    if (method === "POST") return await create(ctx, account, body, now);
    if (method !== "GET") return notFound();
    const rows = (await allLive(ctx, account, "server")).filter((r) =>
      matchesSelector(r.labels, query.label_selector),
    );
    // Paged before rendering; what rendering reads is read once.
    const v = await view(ctx, account);
    return page("servers", rows, query, (r) => serverJson(v, r, now));
  }
  const n = Number(id);
  const row = /^\d+$/.test(id) ? await live(ctx, account, "server", n) : null;
  if (row === null) return notFound();
  if (sub === undefined) {
    if (method === "GET") {
      return ok({ server: serverJson(await view(ctx, account), row, now) });
    }
    if (method === "PUT") {
      if (body.labels !== undefined) {
        await setLabels(ctx, row, labelsFrom(body.labels));
      }
      if (typeof body.name === "string") {
        await ctx.db.patch("fakeResources", row._id, { name: body.name });
      }
      const after = (await ctx.db.get("fakeResources", row._id)) ?? row;
      return ok({ server: serverJson(await view(ctx, account), after, now) });
    }
    if (method === "DELETE") {
      await deleteServer(ctx, row, now);
      return ok({
        action: action(n, "delete_server", [{ id: n, type: "server" }], now),
      });
    }
    return notFound();
  }
  if (sub === "actions" && method === "POST" && act !== undefined) {
    const power = POWER[act];
    if (power === undefined) return notFound();
    await ctx.db.patch("fakeResources", row._id, { state: power.state });
    return ok({
      action: action(n, power.command, [{ id: n, type: "server" }], now),
    });
  }
  return notFound();
}
