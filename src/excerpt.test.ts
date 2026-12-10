import { describe, expect, test } from "vitest";
import { excerpt } from "./excerpt";
import { REGIONS } from "./regions";

const sample = [
  "const before = 1;",
  "function f() {",
  "  // #region inner",
  "  const a = 1;",
  "  if (a) {",
  "    return a;",
  "  }",
  "  // #endregion",
  "}",
].join("\n");

describe("excerpt", () => {
  test("excerpt returns the dedented region", () => {
    expect(excerpt(sample, "inner")).toBe(
      ["const a = 1;", "if (a) {", "  return a;", "}"].join("\n"),
    );
  });

  test("a missing region throws", () => {
    expect(() => excerpt(sample, "nope")).toThrow(/region nope not found/);
  });

  test("every region the page shows exists in the real source", () => {
    expect(REGIONS.length).toBeGreaterThan(0);
    for (const { source, region } of REGIONS) {
      expect(excerpt(source, region).trim()).not.toBe("");
    }
    const fleet = REGIONS.find((r) => r.region === "fleet");
    expect(fleet && excerpt(fleet.source, fleet.region)).toContain(
      "simulated: true",
    );
  });

  test("region names are unique", () => {
    const names = REGIONS.map((r) => r.region);
    expect(new Set(names).size).toBe(names.length);
  });

  test("a region may nest inside another; inner markers are left out", () => {
    const source = [
      "// #region outer",
      "a",
      "// #region inner",
      "b",
      "// #endregion",
      "c",
      "// #endregion",
    ].join("\n");
    expect(excerpt(source, "outer")).toBe("a\nb\nc");
    expect(excerpt(source, "inner")).toBe("b");
  });
});
