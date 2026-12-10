import { useMutation, useQuery_experimental as useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../convex/_generated/api";
import { Countdown } from "./Countdown";
import { money } from "./format";
import { clock, Refusal, refusalOf, useRun } from "./refusal";

export type Chain = FunctionReturnType<typeof api.servers.mine>[number];
export type Attempt = Chain["attempts"][number];
export type Status = Attempt["status"];

/** The statuses that count against the 3-server limit and can still change. */
export const LIVE = new Set<Status>([
  "requested",
  "creating",
  "unknown",
  "created",
  "booted",
  "deleting",
]);

const POWERABLE = new Set<Status>(["created", "booted"]);

/** The caller's servers, as attempt chains: the one subscription the panels share. */
export function useServers() {
  return useQuery({ query: api.servers.mine, args: {} });
}

/** The attempt that is the server now: the chain's last, in candidate order. */
export const current = (chain: Chain): Attempt =>
  chain.attempts[chain.attempts.length - 1] ?? (chain.attempts[0] as Attempt);

export const statusClass = (status: string) => `status status-${status}`;

function Cost({ cost }: { cost: Attempt["costAtCreation"] }) {
  if (!cost || (cost.hourly === undefined && cost.monthly === undefined)) {
    return <span className="muted">unknown</span>;
  }
  return (
    <>
      {money(cost.hourly, cost.currency, 4)} an hour,{" "}
      {money(cost.monthly, cost.currency, 2)} a month
    </>
  );
}

/** Where each candidate the create tried ended, in the region's order. */
function Attempts({ chain }: { chain: Chain }) {
  if (chain.attempts.length < 2) return null;
  return (
    <ol className="attempts small">
      {chain.attempts.map((a) => (
        <li key={a.id}>
          <span className="muted">
            candidate {(a.attempt?.index ?? 0) + 1}
            {a.attempt && ` of ${a.attempt.of}`}:
          </span>{" "}
          <code>{a.account}</code> <code>{a.location ?? "?"}</code>{" "}
          <span className={statusClass(a.status)}>{a.status}</span>
          {a.failure && <span className="failure"> {a.failure}</span>}
        </li>
      ))}
    </ol>
  );
}

/** One server: its chain of attempts, what it costs, and its buttons. */
export function ServerRow({ chain }: { chain: Chain }) {
  const power = useMutation(api.servers.power);
  const remove = useMutation(api.servers.remove);
  const unprotect = useMutation(api.adopt.unprotect);
  const { pending, refusal, run } = useRun();
  const now = current(chain);
  const live = LIVE.has(now.status);

  return (
    <li className={live ? undefined : "closed"}>
      <div className="object-head">
        <span className={statusClass(now.status)}>{now.status}</span>
        <span className="object-name">{now.name}</span>
        {now.adopted && <span className="tag">adopted</span>}
        {now.protected && <span className="tag tag-warn">protected</span>}
        {now.expiresAt !== undefined && live && (
          <span className="small muted">
            deleted in <Countdown to={now.expiresAt} />
          </span>
        )}
        {now.deletedAt !== undefined && (
          <span className="small muted">deleted at {clock(now.deletedAt)}</span>
        )}
      </div>
      <dl className="facts small">
        <dt>landed in</dt>
        <dd>
          <code>{now.account}</code>, <code>{now.location ?? "?"}</code>
          {now.serverType && (
            <>
              , <code>{now.serverType}</code>
            </>
          )}
        </dd>
        <dt>IP</dt>
        <dd>
          {now.ip ? <code>{now.ip}</code> : <span className="muted">none</span>}
          {now.reservedIp && <span className="tag">reserved</span>}
        </dd>
        <dt>cost at creation</dt>
        <dd>
          <Cost cost={now.costAtCreation} />
        </dd>
        <dt>id</dt>
        <dd>
          <code className="token">{chain.id}</code>
        </dd>
        {now.observed && (
          <>
            <dt>provider says</dt>
            <dd>
              <code>{now.observed.state}</code>
              {now.observed.missing && " (missing)"}{" "}
              <span className="muted">at {clock(now.observed.at)}</span>
            </dd>
          </>
        )}
        {now.bootedAt !== undefined && (
          <>
            <dt>booted</dt>
            <dd>{clock(now.bootedAt)}</dd>
          </>
        )}
        {now.failure && (
          <>
            <dt>failure</dt>
            <dd className="failure">{now.failure}</dd>
          </>
        )}
      </dl>
      <Attempts chain={chain} />
      {live && now.status !== "deleting" && (
        <div className="actions">
          {POWERABLE.has(now.status) && (
            <>
              <button
                type="button"
                className="secondary"
                disabled={pending}
                onClick={() => run(() => power({ id: now.id, action: "off" }))}
              >
                Power off
              </button>
              <button
                type="button"
                className="secondary"
                disabled={pending}
                onClick={() => run(() => power({ id: now.id, action: "on" }))}
              >
                Power on
              </button>
              <button
                type="button"
                className="secondary"
                disabled={pending}
                onClick={() =>
                  run(() => power({ id: now.id, action: "reboot" }))
                }
              >
                Reboot
              </button>
            </>
          )}
          <button
            type="button"
            className="secondary"
            disabled={pending}
            onClick={() => run(() => remove({ id: now.id }))}
          >
            Delete
          </button>
          {now.protected && (
            <button
              type="button"
              className="secondary"
              disabled={pending}
              onClick={() => run(() => unprotect({ id: now.id }))}
            >
              Unprotect
            </button>
          )}
        </div>
      )}
      <Refusal refusal={refusal} />
    </li>
  );
}

/**
 * One create, with the options given: for the panels that each show one
 * thing a create can run into.
 */
export function QuickCreate({
  label,
  callsHome = true,
  expiry = 5,
}: {
  label: string;
  callsHome?: boolean;
  expiry?: 5 | 10;
}) {
  const create = useMutation(api.servers.create);
  const { pending, refusal, run } = useRun();
  return (
    <>
      <div className="actions">
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => create({ expiry, callsHome }))}
        >
          {pending ? "Creating…" : label}
        </button>
      </div>
      <Refusal refusal={refusal} />
    </>
  );
}

/** The newest server, as the panels below the main list show it. */
export function Newest() {
  const servers = useServers();
  if (servers.status === "pending") return <p className="muted">Loading…</p>;
  if (servers.status === "error") {
    return <Refusal refusal={refusalOf(servers.error)} />;
  }
  // Made by a create here, not adopted: adoption has its own panel.
  const newest = servers.data.find((c) => !c.attempts[0]?.adopted);
  if (!newest) return <p className="muted small">No server yet.</p>;
  return (
    <>
      <h3 className="sub">Your newest server</h3>
      <ul className="rows objects">
        <ServerRow chain={newest} />
      </ul>
    </>
  );
}

function Choice<T extends string | number | boolean>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>{legend}</legend>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          className="pick"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

/** Create a server in region `europe`, then every server of the caller's, live. */
export function Servers() {
  const create = useMutation(api.servers.create);
  const servers = useServers();
  const [expiry, setExpiry] = useState<5 | 10>(5);
  const [callsHome, setCallsHome] = useState(true);
  const { pending, refusal, run } = useRun();
  const live =
    servers.status === "success"
      ? servers.data.filter((c) => LIVE.has(current(c).status)).length
      : null;

  return (
    <>
      <div className="form">
        <Choice
          legend="Deleted after"
          options={[
            { value: 5 as const, label: "5 minutes" },
            { value: 10 as const, label: "10 minutes" },
          ]}
          value={expiry}
          onChange={setExpiry}
        />
        <Choice
          legend="When it boots"
          options={[
            { value: true, label: "Calls home" },
            { value: false, label: "Never calls home" },
          ]}
          value={callsHome}
          onChange={setCallsHome}
        />
      </div>
      <div className="actions">
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => create({ expiry, callsHome }))}
        >
          {pending ? "Creating…" : "Create a server"}
        </button>
        {live !== null && (
          <span className="small muted">{live} of 3 running</span>
        )}
      </div>
      <Refusal refusal={refusal} />
      {servers.status === "pending" && <p className="muted">Loading…</p>}
      {servers.status === "error" && (
        <Refusal refusal={refusalOf(servers.error)} />
      )}
      {servers.status === "success" &&
        (servers.data.length === 0 ? (
          <p className="muted">No servers yet.</p>
        ) : (
          <ul className="rows objects">
            {servers.data.map((chain) => (
              <ServerRow key={chain.id} chain={chain} />
            ))}
          </ul>
        ))}
    </>
  );
}
