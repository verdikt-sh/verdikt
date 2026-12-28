import { bytesOf, bytesText, daysOf } from "@repo/host/command/amounts";
import { describe, expect, it } from "vitest";

describe("the sizes of a command", () => {
  it.each([
    ["500", 500],
    ["500MB", 500_000_000],
    ["1.5 gb", 1_500_000_000],
  ])("reads %s", (text, bytes) => {
    expect(bytesOf(text, "")).toBe(bytes);
  });

  it.each(["", "0", "-3", "many", "3 miles", "999999999TB"])(
    "refuses %s",
    (text) => {
      expect(() => bytesOf(text, "")).toThrow("--bytes takes a size");
    },
  );

  it.each([
    [0, "0 B"],
    [999, "999 B"],
    [1500, "1.5 kB"],
    [250_000_000, "250 MB"],
  ])("writes %d", (bytes, text) => {
    expect(bytesText(bytes)).toBe(text);
  });

  it("reads days, and nothing else", () => {
    expect(daysOf("90", "")).toBe(90);
    expect(() => daysOf("0", "")).toThrow("--days");
    expect(() => daysOf("1.5", "")).toThrow("--days");
  });
});
