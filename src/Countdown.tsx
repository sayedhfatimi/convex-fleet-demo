import { useEffect, useState } from "react";
import { remaining } from "./format";

/**
 * Minutes and seconds to `to`. It only counts: the server's delete happens
 * on the server, at that instant, whether or not this page is open.
 */
export function Countdown({ to }: { to: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="countdown" role="timer">
      {remaining(to, now)}
    </span>
  );
}
