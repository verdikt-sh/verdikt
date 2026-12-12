import type { ProblemReportAsk } from "@repo/sdk/electron-bridge";
import { Copy, Flag, type LucideIcon } from "lucide-react";

import {
  fixedSource,
  type MenuContext,
  type MenuItem,
  type RunOutcome,
  type Source,
} from "~/features/command-menu/lib/sources";
import { askProblemReport } from "~/lib/problem-report-ask";

type ReportRow = {
  id: string;
  ask: ProblemReportAsk;
  title: string;
  alsoFoundBy: string;
  note: string;
  icon: LucideIcon;
  outcome: RunOutcome;
};

const REPORT: ReportRow = {
  id: "report:report",
  ask: "report",
  title: "Report a problem…",
  alsoFoundBy: "bug feedback issue",
  note: "Help",
  icon: Flag,
  outcome: "opened",
};

const COPY_DIAGNOSTICS: ReportRow = {
  id: "report:copy-diagnostics",
  ask: "copy-diagnostics",
  title: "Copy diagnostics",
  alsoFoundBy: "report a problem",
  note: "Help",
  icon: Copy,
  outcome: "stayed",
};

const REPORT_SESSION: ReportRow = {
  ...REPORT,
  id: "report:session",
  title: "Report a problem with this session…",
  note: "Session",
};

const NO_ROWS: readonly ReportRow[] = [];

const ANYWHERE = sourceOf([REPORT, COPY_DIAGNOSTICS]);

const ON_A_SESSION = sourceOf([REPORT, COPY_DIAGNOSTICS, REPORT_SESSION]);

export function reportSource({
  onScreen,
}: Pick<MenuContext, "onScreen">): Source<ReportRow> {
  return (onScreen?.sessionId ?? null) === null ? ANYWHERE : ON_A_SESSION;
}

export function namesTheReport([first]: readonly MenuItem[]): boolean {
  return (
    first?.id === REPORT.id &&
    first.name.marks.some(
      ([start, end]) => start === 0 && end >= "Report".length,
    )
  );
}

function sourceOf(rows: readonly ReportRow[]): Source<ReportRow> {
  return fixedSource({
    heading: "Help",
    rows,
    resting: NO_ROWS,
    candidate: ({ title, alsoFoundBy }) => ({
      name: title,
      context: alsoFoundBy,
    }),
    present: ({ row, nameMarks }) => ({
      id: row.id,
      icon: row.icon,
      name: { text: row.title, marks: nameMarks },
      context: null,
      end: { kind: "note", text: row.note },
      disabled: false,
      faded: false,
      run: ({ opener }) => {
        askProblemReport(row.ask, { opener });
        return Promise.resolve(row.outcome);
      },
    }),
  });
}
