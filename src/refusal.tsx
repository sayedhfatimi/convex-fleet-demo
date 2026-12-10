import { ConvexError } from "convex/values";
import { useCallback, useState } from "react";

/**
 * A refusal as the page shows it: the server's message and its code, and for
 * the component's `CAPABILITY` the capability the provider lacks.
 */
export type RefusalInfo = {
  code?: string;
  capability?: string;
  message: string;
};

const FALLBACK = "Something went wrong. Try again in a moment.";

/**
 * The `{ code, message }` a `ConvexError` carries, from the demo's own
 * refusals and the component's `FleetError`s (`PROTECTED`, `CAPACITY`,
 * `PINNED`, `CAPABILITY`, ...). Anything else (a network blip, a redacted
 * server error) gets a generic message.
 */
export function refusalOf(error: unknown): RefusalInfo {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (typeof data === "object" && data !== null) {
      const message =
        "message" in data && typeof data.message === "string"
          ? data.message
          : FALLBACK;
      const code =
        "code" in data && typeof data.code === "string" ? data.code : undefined;
      const capability =
        "capability" in data && typeof data.capability === "string"
          ? data.capability
          : undefined;
      return capability === undefined
        ? { code, message }
        : { code, capability, message };
    }
  }
  return { message: FALLBACK };
}

/** The server's refusal, inline; the live region is always there so it is announced. */
export function Refusal({ refusal }: { refusal: RefusalInfo | null }) {
  return (
    <div className="refusal" aria-live="polite">
      {refusal && (
        <p className="refused">
          {refusal.code && (
            <code className="code-tag">
              {refusal.code}
              {refusal.capability && ` ${refusal.capability}`}
            </code>
          )}{" "}
          {refusal.message}
        </p>
      )}
    </div>
  );
}

/** Run one mutation at a time, keeping its refusal for the panel to show. */
export function useRun() {
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<RefusalInfo | null>(null);
  const run = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
      setPending(true);
      setRefusal(null);
      try {
        return await work();
      } catch (error) {
        setRefusal(refusalOf(error));
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [],
  );
  return { pending, refusal, run, setRefusal };
}

/** A clock time, to the second. */
export const clock = (at: number) =>
  new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
