import { useQuery_experimental as useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../convex/_generated/api";
import { day, memory, money } from "./format";
import { clock, Refusal, refusalOf } from "./refusal";

type Provider = "hetzner" | "aws" | "vultr" | "linode" | "digitalocean";
type Summary = FunctionReturnType<typeof api.catalogView.providers>[number];
type View = FunctionReturnType<typeof api.catalogView.types>;

const NAMES: Record<Provider, string> = {
  hetzner: "Hetzner",
  aws: "AWS",
  vultr: "Vultr",
  linode: "Linode",
  digitalocean: "DigitalOcean",
};

const isProvider = (p: string): p is Provider => p in NAMES;

/** The stock signal as the provider gives it; `null` is unknown, never available. */
function Stock({ available }: { available: boolean | null }) {
  if (available === null) return <span className="muted">unknown</span>;
  return (
    <span className={available ? "stock-yes" : "stock-no"}>
      {available ? "true" : "false"}
    </span>
  );
}

/** Why a provider shows no types. */
function Empty({ summary }: { summary: Summary }) {
  if (!summary.configured) {
    return (
      <p className="muted">
        {NAMES[summary.provider as Provider] ?? summary.provider} isn&apos;t
        configured on this deployment: its read-only credentials aren&apos;t all
        set, so it has no catalog here.
      </p>
    );
  }
  return (
    <p className="muted">Not synced yet: the catalog sync runs every hour.</p>
  );
}

function Table({ view }: { view: View }) {
  const located = view.locations.filter((l) =>
    view.types.some((t) => t.locations.some((p) => p.code === l.code)),
  );
  const [picked, setPicked] = useState<string | null>(null);
  const location =
    located.find((l) => l.code === picked)?.code ?? located[0]?.code ?? null;
  if (location === null) {
    return <p className="muted">No type is offered in any location.</p>;
  }
  const rows = view.types
    .map((t) => ({ t, at: t.locations.find((p) => p.code === location) }))
    .filter(
      (
        r,
      ): r is {
        t: View["types"][number];
        at: View["types"][number]["locations"][number];
      } => r.at !== undefined,
    )
    .sort(
      (a, b) =>
        Number(a.at.hourly ?? Number.POSITIVE_INFINITY) -
          Number(b.at.hourly ?? Number.POSITIVE_INFINITY) ||
        a.t.type.localeCompare(b.t.type),
    );
  const bestEffort = rows.some((r) => !r.t.pricesComplete);

  return (
    <>
      <div className="form">
        <label htmlFor="catalog-location">Location</label>
        <select
          id="catalog-location"
          value={location}
          onChange={(e) => setPicked(e.target.value)}
        >
          {located.map((l) => (
            <option key={l.code} value={l.code}>
              {l.code}
              {(l.city || l.country) &&
                ` (${[l.city, l.country].filter(Boolean).join(", ")})`}
            </option>
          ))}
        </select>
        <span className="small muted">
          {rows.length} type{rows.length === 1 ? "" : "s"}
        </span>
      </div>
      {bestEffort && (
        <p className="small muted">
          Prices marked <span className="tag tag-warn">best-effort</span> may be
          missing or incomplete: the provider&apos;s price list doesn&apos;t
          cover every type in every location.
        </p>
      )}
      <div className="table-wrap catalog-table">
        <table className="audit">
          <thead>
            <tr>
              <th scope="col">Type</th>
              <th scope="col">CPUs</th>
              <th scope="col">Memory</th>
              <th scope="col">Arch</th>
              <th scope="col">Hourly (net)</th>
              <th scope="col">Monthly (net)</th>
              <th scope="col">In stock</th>
              <th scope="col">Deprecated</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, at }) => {
              const deprecated = at.deprecated ?? t.deprecated;
              return (
                <tr key={t.type}>
                  <td>
                    <code>{t.type}</code>
                  </td>
                  <td>{t.cpus}</td>
                  <td>{memory(t.memoryMb)}</td>
                  <td>{t.arch}</td>
                  <td>
                    {money(at.hourly, t.currency, 4)}
                    {!t.pricesComplete && (
                      <span className="tag tag-warn">best-effort</span>
                    )}
                  </td>
                  <td>{money(at.monthly, t.currency, 2)}</td>
                  <td>
                    <Stock available={at.available} />
                  </td>
                  <td>
                    {deprecated === undefined ? (
                      ""
                    ) : (
                      <span className="small">
                        unavailable after {day(deprecated)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {view.more && (
        <p className="small muted">Only the first 1,000 types are shown.</p>
      )}
    </>
  );
}

function Types({ summary }: { summary: Summary & { provider: Provider } }) {
  const view = useQuery({
    query: api.catalogView.types,
    args: { provider: summary.provider },
  });
  if (view.status === "pending") return <p className="muted">Loading…</p>;
  if (view.status === "error")
    return <Refusal refusal={refusalOf(view.error)} />;
  if (view.data.types.length === 0) return <Empty summary={summary} />;
  return <Table key={summary.provider} view={view.data} />;
}

/** The real catalog of five providers, read-only, signed out too. */
export function Catalog() {
  const providers = useQuery({ query: api.catalogView.providers, args: {} });
  const [picked, setChosen] = useState<Provider | null>(null);
  if (providers.status === "pending") return <p className="muted">Loading…</p>;
  if (providers.status === "error") {
    return <Refusal refusal={refusalOf(providers.error)} />;
  }
  // Until one is picked, the first provider with a synced catalog.
  const first = providers.data.find((p) => p.types > 0)?.provider;
  const chosen: Provider =
    picked ?? (first !== undefined && isProvider(first) ? first : "hetzner");
  const summary = providers.data.find((p) => p.provider === chosen);

  return (
    <>
      <fieldset className="choice">
        <legend className="visually-hidden">Provider</legend>
        {providers.data.map((p) =>
          isProvider(p.provider) ? (
            <button
              key={p.provider}
              type="button"
              className="pick"
              aria-pressed={chosen === p.provider}
              onClick={() => setChosen(p.provider as Provider)}
            >
              {NAMES[p.provider]}
            </button>
          ) : null,
        )}
      </fieldset>
      {summary && (
        <>
          <p className="small muted">
            {summary.types} types in {summary.locations} locations
            {summary.syncedAt !== null &&
              `, synced ${day(summary.syncedAt)} at ${clock(summary.syncedAt)}`}
            . Net prices, in the account&apos;s own currency.
          </p>
          <Types summary={{ ...summary, provider: chosen }} />
        </>
      )}
    </>
  );
}
