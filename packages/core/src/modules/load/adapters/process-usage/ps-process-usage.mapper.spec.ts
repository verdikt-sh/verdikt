import { parsePsUsage } from "@repo/core/modules/load/adapters/process-usage/ps-process-usage.mapper";
import { describe, expect, it } from "vitest";

describe("parsePsUsage", () => {
  it("reads the CPU time of macOS and Linux ps, in nanoseconds, and the resident memory in bytes", () => {
    const usages = parsePsUsage(
      [
        "  101   0:01.50   2048",
        "  102  1:02:03.25      1",
        "  103 00:00:07   10",
        "  104 2-00:00:01  4",
      ].join("\n"),
    );

    expect(usages).toEqual([
      { pid: 101, cpuNs: 1_500_000_000, memoryBytes: 2_097_152 },
      { pid: 102, cpuNs: 3_723_250_000_000, memoryBytes: 1024 },
      { pid: 103, cpuNs: 7_000_000_000, memoryBytes: 10_240 },
      { pid: 104, cpuNs: 172_801_000_000_000, memoryBytes: 4096 },
    ]);
  });

  it("skips a line it cannot read", () => {
    expect(parsePsUsage("ps: no such process\n  7 x:y 1\n")).toEqual([]);
  });
});
