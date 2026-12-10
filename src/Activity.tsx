import { useQuery_experimental as useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { clock, Refusal, refusalOf } from "./refusal";

/** The caller's fleet events, newest first: the subscription two panels share. */
export function useActivity() {
  return useQuery({ query: api.activity.mine, args: {} });
}

/** The app's own `onEvent` rows, newest first; `only` narrows to some types. */
export function Activity({ only }: { only?: string[] }) {
  const rows = useActivity();
  if (rows.status === "pending") return <p className="muted">Loading…</p>;
  if (rows.status === "error") {
    return <Refusal refusal={refusalOf(rows.error)} />;
  }
  const shown = only
    ? rows.data.filter((r) => only.includes(r.type))
    : rows.data;
  if (shown.length === 0) {
    return <p className="muted small">No events yet.</p>;
  }
  return (
    <div className="table-wrap">
      <table className="audit">
        <thead>
          <tr>
            <th scope="col">At</th>
            <th scope="col">Event</th>
            <th scope="col">Server</th>
            <th scope="col">Detail</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td>
                <time dateTime={new Date(r.at).toISOString()}>
                  {clock(r.at)}
                </time>
              </td>
              <td>
                <span className={`event event-${r.type}`}>{r.type}</span>
              </td>
              <td>
                {r.resource && <code className="token">{r.resource}</code>}
              </td>
              <td className="detail">{r.detail ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
