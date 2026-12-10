import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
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

/** An SSH key as Hetzner's `ssh_key` object. */
function keyJson(row: Doc<"fakeResources">) {
  return {
    id: row.providerId,
    name: row.name,
    fingerprint: row.fingerprint ?? "",
    public_key: row.publicKey ?? "",
    labels: row.labels,
    created: iso(row.createdAt),
  };
}

/** An MD5-style colon-separated fingerprint (here from SHA-256: a stand-in). */
async function fingerprintOf(publicKey: string): Promise<string> {
  const body = publicKey.trim().split(/\s+/).slice(0, 2).join(" ");
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)),
  );
  return Array.from(digest.slice(0, 16), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join(":");
}

export async function sshKeys(
  ctx: MutationCtx,
  account: string,
  method: string,
  rest: string[],
  query: Record<string, string>,
  body: Json,
  now: number,
): Promise<Reply> {
  const [id, sub] = rest;
  if (id === undefined) {
    if (method === "GET") {
      const rows = (await allLive(ctx, account, "ssh_key")).filter((r) =>
        matchesSelector(r.labels, query.label_selector),
      );
      return page("ssh_keys", rows.map(keyJson), query);
    }
    if (method !== "POST") return notFound();
    const name = typeof body.name === "string" ? body.name : "";
    const publicKey =
      typeof body.public_key === "string" ? body.public_key : "";
    if (name === "" || publicKey === "") {
      return invalid("name and public_key are required");
    }
    const fingerprint = await fingerprintOf(publicKey);
    const keys = await allLive(ctx, account, "ssh_key");
    if (
      (await nameTaken(ctx, account, "ssh_key", name)) ||
      keys.some((k) => k.fingerprint === fingerprint)
    ) {
      return error(409, "uniqueness_error", "SSH key not unique");
    }
    const row = await insert(ctx, {
      account,
      kind: "ssh_key",
      name,
      labels: labelsFrom(body.labels),
      state: "created",
      publicKey,
      fingerprint,
      createdAt: now,
    });
    if (row === null) return FULL();
    return ok({ ssh_key: keyJson(row) }, 201);
  }
  if (sub !== undefined) return notFound();
  const n = Number(id);
  const row = /^\d+$/.test(id) ? await live(ctx, account, "ssh_key", n) : null;
  if (row === null) return notFound();
  if (method === "GET") return ok({ ssh_key: keyJson(row) });
  if (method === "PUT") {
    if (body.labels !== undefined) {
      await setLabels(ctx, row, labelsFrom(body.labels));
    }
    if (typeof body.name === "string") {
      await ctx.db.patch("fakeResources", row._id, { name: body.name });
    }
    return ok({
      ssh_key: keyJson((await ctx.db.get("fakeResources", row._id)) ?? row),
    });
  }
  if (method === "DELETE") {
    await bury(ctx, row, now);
    return ok(null, 204);
  }
  return notFound();
}
