import type {
  StartCheck as StartCheckDto,
  StartQuestion as StartQuestionDto,
} from "@repo/core/modules/flow/flow.service";
import type { StartCheck, StartQuestion } from "@repo/sdk";

export function toStartCheck(check: StartCheckDto): StartCheck {
  return {
    flow: check.flow,
    refused: check.refused,
    missing: [...check.missing],
    secrets: check.secrets.map(({ name, found, ready }) => ({
      name,
      found,
      ready,
    })),
    signIns: check.signIns.map(({ server, url, signedIn }) => ({
      server,
      url,
      signedIn,
    })),
    questions: check.questions.map(toStartQuestion),
  };
}

export function toStartQuestion(question: StartQuestionDto): StartQuestion {
  return {
    role: question.role,
    level: question.level,
    root: question.root,
    script: question.script,
    reason: question.reason,
    fingerprint: question.fingerprint,
    content: question.content,
    diff:
      question.diff === null
        ? null
        : {
            added: question.diff.added,
            removed: question.diff.removed,
            lines: question.diff.lines.map((line) => ({
              change: line.change,
              before: line.before,
              after: line.after,
              text: line.text,
            })),
          },
  };
}
