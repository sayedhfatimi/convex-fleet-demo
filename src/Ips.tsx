import { useMutation, useQuery_experimental as useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { api } from "../convex/_generated/api";
import { IP_LAST_MINUTES_MS, IP_LIFETIME_MS } from "../convex/constants";
import { Countdown } from "./Countdown";

/** The time now, updated every second. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

import { clock, Refusal, refusalOf, useRun } from "./refusal";
import { type Chain, current, LIVE, statusClass, useServers } from "./Servers";

type Ip = FunctionReturnType<typeof api.ips.mine>[number];

function IpRow({ ip, servers }: { ip: Ip; servers: Chain[] }) {
  const create = useMutation(api.servers.create);
  const remove = useMutation(api.ips.remove);
  const { pending, refusal, run } = useRun();
  const live = LIVE.has(ip.status);
  const holders = servers
    .map(current)
    .filter((s) => s.reservedIp === ip.id && LIVE.has(s.status));
  const expires = ip.createdAt + IP_LIFETIME_MS;
  // Re-rendered each second, so the button greys out on time.
  const now = useNow();

  return (
    <li className={live ? undefined : "closed"}>
      <div className="object-head">
        <span className={statusClass(ip.status)}>{ip.status}</span>
        <span className="object-name">{ip.name}</span>
        {live && (
          <span className="small muted">
            deleted in <Countdown to={expires} />
          </span>
        )}
        {ip.deletedAt !== undefined && (
          <span className="small muted">deleted at {clock(ip.deletedAt)}</span>
        )}
      </div>
      <dl className="facts small">
        <dt>address</dt>
        <dd>
          {ip.ip ? <code>{ip.ip}</code> : <span className="muted">…</span>}
        </dd>
        <dt>where</dt>
        <dd>
          <code>{ip.account}</code>, <code>{ip.location ?? "?"}</code>
        </dd>
        <dt>held by</dt>
        <dd>
          {holders.length === 0 ? (
            <span className="muted">no server</span>
          ) : (
            holders.map((s) => (
              <span key={s.id}>
                <code>{s.name}</code>{" "}
                <span className={statusClass(s.status)}>{s.status}</span>
              </span>
            ))
          )}
        </dd>
        {ip.failure && (
          <>
            <dt>failure</dt>
            <dd className="failure">{ip.failure}</dd>
          </>
        )}
      </dl>
      {live && ip.status !== "deleting" && (
        <div className="actions">
          {holders.length === 0 &&
            (ip.status === "created" || ip.status === "booted") && (
              <button
                type="button"
                className="secondary"
                disabled={pending || now >= expires - IP_LAST_MINUTES_MS}
                onClick={() =>
                  run(() =>
                    create({ expiry: 5, callsHome: true, reservedIp: ip.id }),
                  )
                }
              >
                Create a server with this IP
              </button>
            )}
          <button
            type="button"
            className="secondary"
            disabled={pending}
            onClick={() => run(() => remove({ id: ip.id }))}
          >
            Delete
          </button>
        </div>
      )}
      <Refusal refusal={refusal} />
    </li>
  );
}

/** Reserved IPs, and the servers that hold them. */
export function Ips() {
  const ips = useQuery({ query: api.ips.mine, args: {} });
  const servers = useServers();
  const create = useMutation(api.ips.create);
  const { pending, refusal, run } = useRun();
  const chains = servers.status === "success" ? servers.data : [];

  return (
    <>
      <div className="actions">
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => create({}))}
        >
          {pending ? "Reserving…" : "Reserve an IP"}
        </button>
        <span className="small muted">
          in <code>sim-a</code>, <code>fsn1</code>; at most 2 at once
        </span>
      </div>
      <Refusal refusal={refusal} />
      {ips.status === "pending" && <p className="muted">Loading…</p>}
      {ips.status === "error" && <Refusal refusal={refusalOf(ips.error)} />}
      {ips.status === "success" &&
        (ips.data.length === 0 ? (
          <p className="muted">No reserved IPs yet.</p>
        ) : (
          <ul className="rows objects">
            {ips.data.map((ip) => (
              <IpRow key={ip.id} ip={ip} servers={chains} />
            ))}
          </ul>
        ))}
      <p className="small muted">
        A server made with an IP is pinned to the IP&apos;s account and
        location, so it never fails over. Deleting the server leaves the IP; an
        IP a server still holds can&apos;t be deleted until that server is. Each
        IP is deleted 20 minutes after it is made (its server first), and in its
        last 2 minutes it takes no new server. Its server&apos;s row is in{" "}
        <a href="#servers">your servers</a>.
      </p>
    </>
  );
}
