import type { SendKind } from "@repo/server-contract/send-rule";

export const SEND_REPORT_REPOSITORY = Symbol("SEND_REPORT_REPOSITORY");

export interface SendReport {
  memberId: string;
  deviceId: string;
  kind: SendKind;
  sends: boolean;
}

export interface DeviceReport {
  memberId: string;
  deviceId: string;
  sends: ReadonlyMap<SendKind, boolean>;
  at: Date;
}

export interface SendReportRepositoryPort {
  replace(report: DeviceReport): Promise<void>;
  all(): Promise<SendReport[]>;
  devicesOf(memberId: string): Promise<string[]>;
  forget(deviceIds: readonly string[]): Promise<void>;
}
