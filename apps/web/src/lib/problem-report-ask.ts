import type { ReportedFailure } from "@repo/sdk";
import type { ProblemReportAsk } from "@repo/sdk/electron-bridge";

export const REPORT_BUTTON_ID = "report-a-problem";

export type ReportOpening = {
  failure: ReportedFailure | null;
  anchor: DOMRect | null;
  sessionId: string | null;
  opener: HTMLElement | null;
};

type AskListener = (ask: ProblemReportAsk, from: ReportOpening) => void;

export const FROM_NOWHERE: ReportOpening = {
  failure: null,
  anchor: null,
  sessionId: null,
  opener: null,
};

const listeners = new Set<AskListener>();

export function askProblemReport(
  ask: ProblemReportAsk,
  from: Partial<ReportOpening> = {},
): void {
  const opening: ReportOpening = { ...FROM_NOWHERE, ...from };
  for (const listener of listeners) {
    listener(ask, opening);
  }
}

export function onPageAsk(listener: AskListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
