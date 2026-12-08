import { LoadSummaryDomainService } from "@repo/core/modules/load/domain/services/load-summary/load-summary.domain-service";
import { describe, expect, it } from "vitest";

const MB = 1024 * 1024;
const SECOND_NS = 1_000_000_000;

function usage(
  cpuNs: number,
  memoryBytes = MB,
): {
  pid: number;
  cpuNs: number;
  memoryBytes: number;
} {
  return { pid: 10, cpuNs, memoryBytes };
}

describe("LoadSummaryDomainService", () => {
  const summary = new LoadSummaryDomainService();

  describe("the CPU share of a process", () => {
    it("is the CPU time it used over the wall time, in % of one core", () => {
      expect(
        summary.cpuShare({
          previous: usage(SECOND_NS),
          current: usage(SECOND_NS * 6),
          wallNs: 10 * SECOND_NS,
        }),
      ).toBe(50);
    });

    it("is 0 the first time the process is seen", () => {
      expect(
        summary.cpuShare({
          previous: null,
          current: usage(SECOND_NS * 6),
          wallNs: SECOND_NS,
        }),
      ).toBe(0);
    });

    it("is 0 when its CPU counter went backwards", () => {
      expect(
        summary.cpuShare({
          previous: usage(SECOND_NS * 6),
          current: usage(SECOND_NS),
          wallNs: SECOND_NS,
        }),
      ).toBe(0);
    });

    it("is 0 when no wall time passed", () => {
      expect(
        summary.cpuShare({
          previous: usage(0),
          current: usage(SECOND_NS),
          wallNs: 0,
        }),
      ).toBe(0);
    });
  });

  describe("the summary of a minute", () => {
    it("takes the middle sample of an odd count as its median, and the highest as its peak", () => {
      expect(
        summary.summarize([
          { cpu: 30, memoryBytes: 5 * MB },
          { cpu: 10, memoryBytes: 1 * MB },
          { cpu: 20, memoryBytes: 9 * MB },
        ]),
      ).toEqual({
        samples: 3,
        cpuMedian: 20,
        cpuPeak: 30,
        memoryMedian: 5 * MB,
        memoryPeak: 9 * MB,
      });
    });

    it("takes the mean of the two middle samples of an even count, rounding memory to a whole byte", () => {
      expect(
        summary.summarize([
          { cpu: 40, memoryBytes: 4 },
          { cpu: 10, memoryBytes: 1 },
          { cpu: 20, memoryBytes: 2 },
          { cpu: 30, memoryBytes: 5 },
        ]),
      ).toEqual({
        samples: 4,
        cpuMedian: 25,
        cpuPeak: 40,
        memoryMedian: 3,
        memoryPeak: 5,
      });
    });
  });

  describe("the roll-up of an hour", () => {
    it("takes the median of the minute medians and the highest minute peak, over 60 minutes", () => {
      const minutes = Array.from({ length: 60 }, (_, at) => ({
        samples: 6,
        cpuMedian: at,
        cpuPeak: at * 2,
        memoryMedian: at * MB,
        memoryPeak: at * 3 * MB,
      }));

      expect(summary.rollUp(minutes)).toEqual({
        minutes: 60,
        cpuMedian: 29.5,
        cpuPeak: 118,
        memoryMedian: Math.round(29.5 * MB),
        memoryPeak: 177 * MB,
      });
    });

    it("counts only the minutes it was given", () => {
      expect(
        summary.rollUp([
          {
            samples: 6,
            cpuMedian: 5,
            cpuPeak: 90,
            memoryMedian: 7,
            memoryPeak: 8,
          },
          {
            samples: 2,
            cpuMedian: 1,
            cpuPeak: 3,
            memoryMedian: 2,
            memoryPeak: 20,
          },
          {
            samples: 6,
            cpuMedian: 9,
            cpuPeak: 10,
            memoryMedian: 4,
            memoryPeak: 5,
          },
        ]),
      ).toEqual({
        minutes: 3,
        cpuMedian: 5,
        cpuPeak: 90,
        memoryMedian: 4,
        memoryPeak: 20,
      });
    });
  });

  describe("a minute written in two parts", () => {
    it("counts every sample, keeps the higher peaks and weighs each part's median by its samples", () => {
      expect(
        summary.merge(
          {
            samples: 1,
            cpuMedian: 10,
            cpuPeak: 10,
            memoryMedian: 3,
            memoryPeak: 3,
          },
          {
            samples: 2,
            cpuMedian: 40,
            cpuPeak: 60,
            memoryMedian: 1,
            memoryPeak: 2,
          },
        ),
      ).toEqual({
        samples: 3,
        cpuMedian: 30,
        cpuPeak: 60,
        memoryMedian: 2,
        memoryPeak: 3,
      });
    });
  });
});
