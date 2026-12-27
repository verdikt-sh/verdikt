import type { StartCheck as StartCheckDto } from "@repo/core/modules/flow/flow.service";
import { toScriptDiff } from "@repo/host/rpc/mappers/script.mapper";
import { toToolDiff } from "@repo/host/rpc/mappers/tool.mapper";
import type { StartCheck, StartSecret, StartTools } from "@repo/sdk";

type CheckedTools = NonNullable<StartCheckDto["tools"]>;

function toSecret({
  name,
  found,
  ready,
}: StartCheckDto["secrets"][number]): StartSecret {
  return { name, found, ready };
}

function toStartTools(tools: CheckedTools): StartTools {
  return {
    branch: tools.branch,
    canLeaveOut: tools.canLeaveOut,
    secrets: tools.secrets.map(toSecret),
    questions: tools.questions.map((question) => ({
      name: question.name,
      script: question.script,
      language: question.language,
      description: question.description,
      secrets: [...question.secrets],
      confirm: question.confirm,
      helpers: [...question.helpers],
      loadsOutside: question.loadsOutside,
      reason: question.reason,
      fingerprint: question.fingerprint,
      content: question.content,
      diff: question.diff === null ? null : toToolDiff(question.diff),
      changedBy: question.changedBy,
      changedAt: question.changedAt?.toISOString() ?? null,
    })),
  };
}

export function toStartCheck(check: StartCheckDto): StartCheck {
  return {
    flow: check.flow,
    refused: check.refused,
    missing: [...check.missing],
    secrets: check.secrets.map(toSecret),
    signIns: check.signIns.map(({ server, url, signedIn }) => ({
      server,
      url,
      signedIn,
    })),
    questions: check.questions.map((question) => ({
      role: question.role,
      level: question.level,
      root: question.root,
      script: question.script,
      reason: question.reason,
      fingerprint: question.fingerprint,
      content: question.content,
      diff: question.diff === null ? null : toScriptDiff(question.diff),
    })),
    tools: check.tools === null ? null : toStartTools(check.tools),
    flowTrusts: check.flowTrusts.map((question) => ({
      flow: question.flow,
      level: question.level,
      path: question.path,
      reason: question.reason,
      branch: question.branch,
      base: question.base,
      content: question.content,
      diff: question.diff === null ? null : toScriptDiff(question.diff),
      changedBy: question.changedBy,
      changedAt: question.changedAt?.toISOString() ?? null,
      tools: [...question.tools],
      fingerprint: question.fingerprint,
    })),
  };
}
