import type {
  PreparedStart as PreparedStartDto,
  StartCheck as StartCheckDto,
  StartQuestion as StartQuestionDto,
} from "@repo/core/modules/flow/flow.service";
import type {
  PreparedStart,
  StartCheck,
  StartQuestion,
  StartSecret,
  StartSignIn,
} from "@repo/sdk";

function toStartSecret(secret: StartCheckDto["secrets"][number]): StartSecret {
  return { name: secret.name, found: secret.found, ready: secret.ready };
}

function toStartSignIn(signIn: StartCheckDto["signIns"][number]): StartSignIn {
  return {
    server: signIn.server,
    url: signIn.url,
    signedIn: signIn.signedIn,
  };
}

export function toStartCheck(check: StartCheckDto): StartCheck {
  return {
    flow: check.flow,
    refused: check.refused,
    missing: [...check.missing],
    secrets: check.secrets.map((secret) => toStartSecret(secret)),
    signIns: check.signIns.map((signIn) => toStartSignIn(signIn)),
    questions: check.questions.map((question) => toStartQuestion(question)),
  };
}

export function toPreparedStart(prepared: PreparedStartDto): PreparedStart {
  return {
    flow: prepared.flow,
    refused: prepared.refused,
    missing: [...prepared.missing],
    secrets: prepared.secrets.map((secret) => toStartSecret(secret)),
    signIns: prepared.signIns.map((signIn) => toStartSignIn(signIn)),
    questions: prepared.questions.map((question) => toStartQuestion(question)),
    permissionMode: prepared.permissionMode,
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
