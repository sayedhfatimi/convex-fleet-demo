import { useMutation, useQuery_experimental as useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { ProviderView } from "./ProviderView";
import { clock, Refusal, refusalOf, useRun } from "./refusal";

function Plant() {
  const leak = useMutation(api.plant.leak);
  const foreign = useMutation(api.plant.foreign);
  const unlabelled = useMutation(api.plant.unlabelled);
  const now = useMutation(api.sweep.now);
  const { pending, refusal, run } = useRun();
  return (
    <>
      <div className="actions">
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() => run(() => leak({}))}
        >
          Plant a leaked server
        </button>
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() => run(() => foreign({}))}
        >
          Plant another fleet&apos;s server
        </button>
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() => run(() => unlabelled({}))}
        >
          Plant an unlabelled server
        </button>
      </div>
      <div className="actions">
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => now({}))}
        >
          Sweep now
        </button>
        <span className="small muted">
          or wait: the cron sweeps every 2 minutes
        </span>
      </div>
      <Refusal refusal={refusal} />
    </>
  );
}

/** What the sweeps decided about the caller's resources, newest first. */
function Findings() {
  const findings = useQuery({ query: api.sweep.findings, args: {} });
  if (findings.status === "pending") return <p className="muted">Loading…</p>;
  if (findings.status === "error") {
    return <Refusal refusal={refusalOf(findings.error)} />;
  }
  if (findings.data.length === 0) {
    return <p className="muted small">No findings yet.</p>;
  }
  return (
    <div className="table-wrap">
      <table className="audit">
        <thead>
          <tr>
            <th scope="col">At</th>
            <th scope="col">Resource</th>
            <th scope="col">Action</th>
            <th scope="col">Reason</th>
          </tr>
        </thead>
        <tbody>
          {findings.data.map((f) => (
            <tr key={`${f.account}/${f.kind}/${f.providerId}`}>
              <td>
                <time dateTime={new Date(f.at).toISOString()}>
                  {clock(f.at)}
                </time>
              </td>
              <td>
                <code className="token">{f.name || f.providerId}</code>
                <div className="small muted">
                  {f.kind} {f.providerId} in <code>{f.account}</code>
                </div>
              </td>
              <td>
                <span className={`event event-${f.action}`}>{f.action}</span>
              </td>
              <td className="detail">{f.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Plant leaks and strangers, sweep, and read what the sweep decided. */
export function Sweep() {
  return (
    <>
      <Plant />
      <h3 className="sub">What you planted, as the provider holds it</h3>
      <ProviderView only={["leak", "foreign", "unlabelled"]} />
      <h3 className="sub">Findings</h3>
      <Findings />
    </>
  );
}
