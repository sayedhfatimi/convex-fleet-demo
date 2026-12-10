import { useMutation } from "convex/react";
import { api } from "../convex/_generated/api";
import { Labels, useProviderView } from "./ProviderView";
import { Refusal, refusalOf, useRun } from "./refusal";
import { ServerRow, useServers } from "./Servers";

/** Plant an "existing" server, adopt it, and see it protected until unprotected. */
export function Adopt() {
  const existing = useMutation(api.plant.existing);
  const adopt = useMutation(api.adopt.existing);
  const held = useProviderView();
  const servers = useServers();
  const { pending, refusal, run } = useRun();

  const chains = servers.status === "success" ? servers.data : [];
  const adopted = chains.filter((c) => c.attempts.some((a) => a.adopted));
  const adoptedIds = new Set(
    adopted.flatMap((c) => c.attempts.map((a) => a.providerId)),
  );
  const planted =
    held.status === "success"
      ? held.data.filter((r) => r.planted === "existing")
      : [];

  return (
    <>
      <div className="actions">
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() => run(() => existing({}))}
        >
          Plant an existing server
        </button>
      </div>
      <Refusal refusal={refusal} />
      {held.status === "error" && <Refusal refusal={refusalOf(held.error)} />}
      {planted.length > 0 && (
        <ul className="rows">
          {planted.map((r) => {
            const id = String(r.providerId);
            const isAdopted = adoptedIds.has(id);
            return (
              <li key={id}>
                <div className="object-head">
                  <span className="object-name">
                    <code>{r.name}</code>
                  </span>
                  <span className="small muted">
                    id {id} in <code>{r.account}</code>, {r.status}
                  </span>
                </div>
                <div className="small">
                  <Labels labels={r.labels} />
                </div>
                {!isAdopted && (
                  <div className="actions">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => adopt({ providerId: id }))}
                    >
                      Adopt it
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <h3 className="sub">Adopted servers</h3>
      {adopted.length === 0 ? (
        <p className="muted small">None yet.</p>
      ) : (
        <ul className="rows objects">
          {adopted.map((chain) => (
            <ServerRow key={chain.id} chain={chain} />
          ))}
        </ul>
      )}
    </>
  );
}
