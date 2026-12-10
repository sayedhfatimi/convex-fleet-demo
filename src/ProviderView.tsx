import { useQuery_experimental as useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../convex/_generated/api";
import { clock, Refusal, refusalOf } from "./refusal";

export type Held = FunctionReturnType<typeof api.providerView.mine>[number];

/** What the simulated Hetzner holds for the caller: the subscription three panels share. */
export function useProviderView() {
  return useQuery({ query: api.providerView.mine, args: {} });
}

const KINDS: Record<Held["kind"], string> = {
  server: "server",
  primary_ip: "primary IP",
  firewall: "firewall",
  ssh_key: "SSH key",
};

export function Labels({ labels }: { labels: Record<string, string> }) {
  const entries = Object.entries(labels);
  if (entries.length === 0) return <span className="muted">no labels</span>;
  return (
    <span className="patterns">
      {entries.map(([k, v]) => (
        <code key={k} className="pattern token">
          {k}={v}
        </code>
      ))}
    </span>
  );
}

/** The provider's own rows, as its API would list them; `only` narrows by `planted`. */
export function ProviderView({ only }: { only?: Held["planted"][] }) {
  const held = useProviderView();
  if (held.status === "pending") return <p className="muted">Loading…</p>;
  if (held.status === "error") {
    return <Refusal refusal={refusalOf(held.error)} />;
  }
  const rows = only
    ? held.data.filter((r) => only.includes(r.planted))
    : held.data;
  if (rows.length === 0) {
    return (
      <p className="muted small">
        The simulated Hetzner holds nothing of yours.
      </p>
    );
  }
  return (
    <div className="table-wrap">
      <table className="audit">
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Kind</th>
            <th scope="col">Where</th>
            <th scope="col">Status</th>
            <th scope="col">Labels</th>
            <th scope="col">Made</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.account}/${r.kind}/${r.providerId}`}>
              <td>
                <code className="token">{r.name}</code>
                {r.planted && <span className="tag">planted: {r.planted}</span>}
                <div className="small muted">id {r.providerId}</div>
              </td>
              <td>{KINDS[r.kind]}</td>
              <td>
                <code>{r.account}</code>
                {r.location && (
                  <>
                    {" "}
                    <code>{r.location}</code>
                  </>
                )}
                {r.ip && (
                  <div>
                    <code>{r.ip}</code>
                  </div>
                )}
              </td>
              <td>{r.status}</td>
              <td>
                <Labels labels={r.labels} />
              </td>
              <td>
                <time dateTime={new Date(r.createdAt).toISOString()}>
                  {clock(r.createdAt)}
                </time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
