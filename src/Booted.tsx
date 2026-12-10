import { Activity } from "./Activity";
import { Newest, QuickCreate } from "./Servers";

/** One server that calls home and one that never does; their boot events. */
export function Booted() {
  return (
    <>
      <div className="pair">
        <QuickCreate label="Create one that calls home" callsHome />
        <QuickCreate
          label="Create one that never calls home"
          callsHome={false}
        />
      </div>
      <Newest />
      <h3 className="sub">Boot events</h3>
      <Activity only={["booted", "bootMissed"]} />
    </>
  );
}
