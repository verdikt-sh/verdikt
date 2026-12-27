import { writtenDurationMs } from "@repo/core/libs/text/written-duration";
import { describe, expect, it } from "vitest";

describe("writtenDurationMs", () => {
  it.each([
    ["1s", 1000],
    ["90s", 90_000],
    ["10m", 600_000],
    ["24h", 86_400_000],
  ])("reads %s", (written, ms) => {
    expect(writtenDurationMs(written)).toBe(ms);
  });

  it.each(["0s", "25h", "10", "10 m", "1d", "-1s", ""])(
    "refuses %j",
    (written) => {
      expect(writtenDurationMs(written)).toBeNull();
    },
  );
});
