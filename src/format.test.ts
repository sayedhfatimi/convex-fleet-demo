import { describe, expect, test } from "vitest";
import { costLine, memory, money, remaining } from "./format";

describe("money", () => {
  test("a decimal string reads in its currency", () => {
    expect(money("4.5100000000", "EUR", 2)).toMatch(/4\.51/);
    expect(money("4.5100000000", "EUR", 2)).toMatch(/€|EUR/);
  });

  test("small hourly prices keep their digits", () => {
    expect(money("0.0072", "USD", 4)).toMatch(/0\.0072/);
  });

  test("no price, or one that isn't a number, reads as a dash", () => {
    expect(money(undefined, "EUR", 2)).toBe("—");
    expect(money("n/a", "EUR", 2)).toBe("—");
  });

  test("an unknown currency code still shows the amount and the code", () => {
    expect(money("1.5", "NOTACODE", 2)).toBe("1.50 NOTACODE");
  });
});

describe("costLine", () => {
  test("a priced cost reads per hour and per month", () => {
    const line = costLine({
      hourly: "0.0104",
      monthly: "6.4900",
      currency: "EUR",
      source: "catalog",
    });
    expect(line).toMatch(/0\.0104.* an hour, .*6\.49.* a month/);
  });

  test("no cost, an unknown one, or one without a currency is unknown", () => {
    expect(costLine(undefined)).toBeNull();
    expect(costLine({ source: "unknown" })).toBeNull();
    expect(costLine({ hourly: "0.01", source: "app" })).toBeNull();
    expect(costLine({ currency: "EUR", source: "catalog" })).toBeNull();
  });
});

describe("memory", () => {
  test("whole gigabytes, and fractions under one", () => {
    expect(memory(4096)).toBe("4 GB");
    expect(memory(512)).toBe("0.5 GB");
    expect(memory(1536)).toBe("1.5 GB");
  });
});

describe("remaining", () => {
  test("minutes and seconds to a moment, never below zero", () => {
    expect(remaining(65_000, 0)).toBe("1:05");
    expect(remaining(0, 10_000)).toBe("0:00");
    expect(remaining(600_000, 0)).toBe("10:00");
  });
});
