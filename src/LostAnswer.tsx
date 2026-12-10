import { useMutation } from "convex/react";
import { api } from "../convex/_generated/api";
import { useSwitches } from "./Failover";
import { Refusal, refusalOf, useRun } from "./refusal";
import { Newest, QuickCreate } from "./Servers";

/** Arm the simulated Hetzner to lose its next answer, then create. */
export function LostAnswer() {
  const switches = useSwitches();
  const set = useMutation(api.switches.set);
  const { pending, refusal, run } = useRun();
  if (switches.status === "pending") return <p className="muted">Loading…</p>;
  if (switches.status === "error") {
    return <Refusal refusal={refusalOf(switches.error)} />;
  }
  const armed = switches.data.loseNext;

  return (
    <>
      <div className="actions">
        {armed ? (
          <>
            <span className="tag tag-warn">armed</span>
            <span className="small">
              Your next create&apos;s answer will be lost.
            </span>
            <button
              type="button"
              className="secondary"
              disabled={pending}
              onClick={() => run(() => set({ loseNext: false }))}
            >
              Disarm
            </button>
          </>
        ) : (
          <button
            type="button"
            className="secondary"
            disabled={pending}
            onClick={() => run(() => set({ loseNext: true }))}
          >
            Lose the next answer
          </button>
        )}
      </div>
      <Refusal refusal={refusal} />
      {/* Never calls home: a booted call would resolve the row before tick does. */}
      <QuickCreate label="Create a server" callsHome={false} />
      <Newest />
    </>
  );
}
