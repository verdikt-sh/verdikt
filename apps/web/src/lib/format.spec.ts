import { expect, it } from "vitest";

import {
  formatAverage,
  formatBytes,
  formatChange,
  formatCount,
  formatPercent,
  formatPercentChange,
  formatSeconds,
  formatStoredBytes,
} from "~/lib/format";

it("writes a count with its thousands separators", () => {
  expect(formatCount(1284)).toBe("1,284");
  expect(formatCount(1)).toBe("1");
});

it("writes seconds to the tenth", () => {
  expect(formatSeconds(9.2)).toBe("9.2");
  expect(formatSeconds(3)).toBe("3.0");
  expect(formatSeconds(1234.56)).toBe("1,234.6");
});

it("signs a change of lines, with the typographic minus for what was removed", () => {
  expect(formatChange(2)).toBe("+2");
  expect(formatChange(1200)).toBe("+1,200");
  expect(formatChange(-1)).toBe("−1");
  expect(formatChange(-0)).toBe("−0");
  expect(formatChange(0)).toBe("+0");
});

it("writes a ratio as a whole percentage", () => {
  expect(formatPercent(1.78255)).toBe("178%");
  expect(formatPercent(0.25)).toBe("25%");
  expect(formatPercent(6)).toBe("600%");
  expect(formatPercent(1)).toBe("100%");
});

it.each([
  [1, "1 byte"],
  [900, "900 bytes"],
  [1024, "1 kB"],
  [1536 * 1024, "1.5 MB"],
  [25 * 1024 * 1024, "25 MB"],
  [2_516_582, "2.4 MB"],
  [3 * 1024 * 1024 * 1024, "3 GB"],
  [2048 * 1024 * 1024 * 1024, "2,048 GB"],
])(
  "writes the size of %i bytes in the largest unit under it",
  (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  },
);

it.each([
  [0, "0 kB"],
  [1, "1 kB"],
  [999_000, "999 kB"],
  [999_001, "1 MB"],
  [1_500_000, "2 MB"],
  [999_499_999, "999 MB"],
  [999_500_000, "1 GB"],
  [1_024_000_000, "1 GB"],
  [1_480_000_000_000, "1,480 GB"],
])("writes %s stored bytes as %s", (bytes, written) => {
  expect(formatStoredBytes(bytes)).toBe(written);
});

it("writes an average with one decimal at most", () => {
  expect(formatAverage(2.1666)).toBe("2.2");
  expect(formatAverage(3)).toBe("3");
});

it("signs a change of a figure as a whole percentage", () => {
  expect(formatPercentChange(-0.316)).toBe("−32%");
  expect(formatPercentChange(1.5)).toBe("+150%");
  expect(formatPercentChange(0)).toBe("0%");
});
