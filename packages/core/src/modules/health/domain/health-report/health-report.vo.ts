import { ValueObject } from "@repo/core/libs/ddd/value-object.base";

export const HEALTH_STATUS = {
  UP: "up",
  DOWN: "down",
} as const;

export type HealthStatus = (typeof HEALTH_STATUS)[keyof typeof HEALTH_STATUS];

export type HealthChecks = Readonly<Record<string, HealthStatus>>;

export interface HealthReportProps {
  checks: HealthChecks;
}

export class HealthReportVO extends ValueObject<HealthReportProps> {
  public get status(): HealthStatus {
    return Object.values(this.props.checks).every(
      (check) => check === HEALTH_STATUS.UP,
    )
      ? HEALTH_STATUS.UP
      : HEALTH_STATUS.DOWN;
  }

  public get checks(): HealthChecks {
    return this.props.checks;
  }

  protected validate(_props: HealthReportProps): void {}
}
