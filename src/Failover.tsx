import { useMutation, useQuery_experimental as useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { Refusal, refusalOf, useRun } from "./refusal";
import { Newest, QuickCreate } from "./Servers";

/** The region's candidates, in the order a create tries them. */
const CANDIDATES = [
  { location: "fsn1", account: "sim-a" },
  { location: "nbg1", account: "sim-a" },
  { location: "hel1", account: "sim-b" },
] as const;

type Location = (typeof CANDIDATES)[number]["location"];

/** The caller's own stock switches on the simulated Hetzner. */
export function useSwitches() {
  return useQuery({ query: api.switches.mine, args: {} });
}

/** Mark the caller's own locations out of stock, then create and watch the chain. */
export function Failover() {
  const switches = useSwitches();
  const set = useMutation(api.switches.set);
  const { pending, refusal, run } = useRun();
  if (switches.status === "pending") return <p className="muted">Loading…</p>;
  if (switches.status === "error") {
    return <Refusal refusal={refusalOf(switches.error)} />;
  }
  const out = new Set(switches.data.outOfStock);
  const toggle = (location: Location) => {
    const next = new Set(out);
    if (next.has(location)) next.delete(location);
    else next.add(location);
    const outOfStock = CANDIDATES.map((c) => c.location).filter((l) =>
      next.has(l),
    );
    return run(() => set({ outOfStock }));
  };

  return (
    <>
      <fieldset className="switches">
        <legend>Out of stock, for you only</legend>
        {CANDIDATES.map((c, i) => (
          <label key={c.location} className="switch">
            <input
              type="checkbox"
              aria-label={`${c.location} on ${c.account} out of stock`}
              checked={out.has(c.location)}
              disabled={pending}
              onChange={() => toggle(c.location)}
            />
            <span>
              {i + 1}. <code>{c.location}</code>{" "}
              <span className="small muted">
                on <code>{c.account}</code>
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <Refusal refusal={refusal} />
      {out.size === CANDIDATES.length && (
        <p className="small muted">
          With every candidate out of stock, a create fails on all three.
        </p>
      )}
      <QuickCreate label="Create a server" />
      <Newest />
    </>
  );
}
