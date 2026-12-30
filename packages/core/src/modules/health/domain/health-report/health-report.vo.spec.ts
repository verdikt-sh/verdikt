import {
  HEALTH_STATUS,
  HealthReportVO,
} from "@repo/core/modules/health/domain/health-report/health-report.vo";
import { describe, expect, it } from "vitest";

describe("HealthReportVO", () => {
  it("is up when every check is up", () => {
    const report = new HealthReportVO({
      checks: { database: HEALTH_STATUS.UP, cache: HEALTH_STATUS.UP },
    });

    expect(report.status).toBe(HEALTH_STATUS.UP);
  });

  it("is down as soon as one check is down", () => {
    const report = new HealthReportVO({
      checks: { database: HEALTH_STATUS.DOWN, cache: HEALTH_STATUS.UP },
    });

    expect(report.status).toBe(HEALTH_STATUS.DOWN);
  });
});
