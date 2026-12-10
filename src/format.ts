/**
 * A catalog price (a decimal string) in its account's currency, to
 * `digits` places at most. No price reads as a dash; a currency code the
 * browser doesn't know is shown as it is.
 */
export function money(
  amount: string | undefined,
  currency: string,
  digits: number,
): string {
  if (amount === undefined) return "—";
  const value = Number(amount);
  if (!Number.isFinite(value)) return "—";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: digits,
    }).format(value);
  } catch {
    return `${value.toFixed(Math.min(digits, 2))} ${currency}`;
  }
}

/**
 * A server's cost at creation, per hour and per month, or `null` when it is
 * unknown: no cost, no figures, or no currency (the component leaves the
 * currency out of an unknown cost).
 */
export function costLine(
  cost:
    | { hourly?: string; monthly?: string; currency?: string; source: string }
    | undefined,
): string | null {
  if (!cost || cost.source === "unknown" || cost.currency === undefined) {
    return null;
  }
  if (cost.hourly === undefined && cost.monthly === undefined) return null;
  return `${money(cost.hourly, cost.currency, 4)} an hour, ${money(cost.monthly, cost.currency, 2)} a month`;
}

/** Memory in gigabytes, as the providers sell it. */
export function memory(mb: number): string {
  const gb = mb / 1024;
  return `${Number.isInteger(gb) ? gb : Number(gb.toFixed(2))} GB`;
}

/** Minutes and seconds from `now` to `to`, never below zero. */
export function remaining(to: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((to - now) / 1000));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** A calendar date, for deprecations. */
export const day = (at: number) =>
  new Date(at).toLocaleDateString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
