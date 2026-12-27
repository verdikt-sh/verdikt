import {
  type ProblemReportFields,
  reportSectionText,
} from "@repo/core/modules/problem-report/problem-report.service";
import type {
  AskedQuestion,
  ReadingHost,
} from "@repo/host/command/command-plan";
import { scriptsAsked, scriptText } from "@repo/host/command/script-review";
import type { ScriptRunState } from "@repo/sdk";
import type { CommandQuestionShown } from "@repo/sdk/command-question";

type Shown = AskedQuestion["shown"];
type ScriptShown = Extract<CommandQuestionShown, { kind: "script" }>;

const CHANGED =
  "The script changed since the question. Answer no: the agent can ask again with the new content.";
const CANNOT_UNDO = "This cannot be undone.";
const ANSWERED: Readonly<Partial<Record<ScriptRunState["status"], string>>> = {
  waiting: CHANGED,
  declined: "The script was already refused. Answer no.",
  absent: "The script is not there any more. Answer no.",
};
const NOT_WAITING =
  "The script does not wait to be trusted any more: it was already answered. Answer no.";

function reportText(report: ProblemReportFields): string {
  return [
    `Title: ${report.title}`,
    `Kind: ${report.type}`,
    ...report.sections.map((section) =>
      reportSectionText(section, report.type),
    ),
  ].join("\n\n");
}

async function repoScriptText(
  host: Pick<ReadingHost, "script">,
  { taskId, script, fingerprint }: ScriptShown,
): Promise<string> {
  const { file, state } = await host.script.get({ taskId, script });
  return state.question?.fingerprint === fingerprint
    ? scriptText({ name: file, ...state.question })
    : (ANSWERED[state.status] ?? NOT_WAITING);
}

async function shownText(
  host: Pick<ReadingHost, "script">,
  shown: Shown,
): Promise<string[]> {
  if (shown === null || shown.kind === "text") {
    return [];
  }
  if (shown.kind === "script") {
    return [await repoScriptText(host, shown)];
  }
  return shown.kind === "report"
    ? [reportText(shown.report)]
    : scriptsAsked(shown.questions).map(scriptText);
}

export async function questionText(
  host: Pick<ReadingHost, "script">,
  {
    text,
    details,
    shown,
    cannotUndo,
    lasting,
  }: Omit<AskedQuestion, "id" | "hidden" | "settlement">,
): Promise<string> {
  const content = await shownText(host, shown);
  return [
    [`${text}.`, ...details].join("\n"),
    ...content.map((part) => part.trimEnd()),
    ...(cannotUndo ? [lasting ?? CANNOT_UNDO] : []),
  ].join("\n\n");
}
