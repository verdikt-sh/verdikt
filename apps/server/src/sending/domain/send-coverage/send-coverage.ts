import { SEND_KINDS, type SendKind } from "@repo/server-contract/send-rule";
import type { SendCoverage } from "@repo/server-contract/sending.contract";

export interface ReportedSend {
  kind: SendKind;
  sends: boolean;
}

export interface KindCoverage {
  kind: SendKind;
  coverage: SendCoverage;
}

function coverageOf(reports: readonly ReportedSend[]): SendCoverage {
  if (reports.length === 0) {
    return "not-known";
  }
  return reports.every(({ sends }) => sends) ? "sends" : "does-not";
}

export function coverageOfMember(
  reports: readonly ReportedSend[],
): KindCoverage[] {
  return SEND_KINDS.map((kind) => ({
    kind,
    coverage: coverageOf(reports.filter((report) => report.kind === kind)),
  }));
}
