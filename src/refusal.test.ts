import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { refusalOf } from "./refusal";

const FALLBACK = "Something went wrong. Try again in a moment.";

describe("refusalOf", () => {
  test("a ConvexError with a code and a message keeps both", () => {
    const error = new ConvexError({
      code: "YOUR_LIMIT",
      message: "You have 3 servers running. Delete one first.",
    });
    expect(refusalOf(error)).toEqual({
      code: "YOUR_LIMIT",
      message: "You have 3 servers running. Delete one first.",
    });
  });

  test("a ConvexError carrying a string gets the generic message", () => {
    expect(refusalOf(new ConvexError("a string"))).toEqual({
      message: FALLBACK,
    });
  });

  test("a ConvexError whose data has no message keeps the code and the generic message", () => {
    expect(refusalOf(new ConvexError({ code: "PROTECTED" }))).toEqual({
      code: "PROTECTED",
      message: FALLBACK,
    });
  });

  test("a plain Error gets the generic message and never leaks its own", () => {
    expect(refusalOf(new Error("secret internals"))).toEqual({
      message: FALLBACK,
    });
  });

  test("the component's CAPABILITY keeps the capability it names", () => {
    const error = new ConvexError({
      code: "CAPABILITY",
      message: "This provider can't do that.",
      capability: "reservedIps",
    });
    expect(refusalOf(error)).toEqual({
      code: "CAPABILITY",
      capability: "reservedIps",
      message: "This provider can't do that.",
    });
  });
});
