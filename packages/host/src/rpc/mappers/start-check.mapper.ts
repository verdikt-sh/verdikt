import type {
  PreparedStart as PreparedStartDto,
  StartCheck as StartCheckDto,
  StartFlowTrust as StartFlowTrustDto,
  StartQuestion as StartQuestionDto,
} from "@repo/core/modules/flow/flow.service";
import { toScriptDiff } from "@repo/host/rpc/mappers/script.mapper";
import { toToolDiff } from "@repo/host/rpc/mappers/tool.mapper";
import type {
  MissingAgent,
  PreparedStart,
  StartCheck,
  StartFlowTrust,
  StartQuestion,
  StartSecret,
  StartTool,
  StartTools,
} from "@repo/sdk";

type CheckedTools = NonNullable<StartCheckDto["tools"]>;

function toSecret({
  name,
  found,
  ready,
}: StartCheckDto["secrets"][number]): StartSecret {
  return { name, found, ready };
}

export function toStartTool(
  question: CheckedTools["questions"][number],
): StartTool {
  return {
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
  };
}

function toStartTools(tools: CheckedTools): StartTools {
  return {
    branch: tools.branch,
    canLeaveOut: tools.canLeaveOut,
    secrets: tools.secrets.map(toSecret),
    questions: tools.questions.map(toStartTool),
  };
}

export function toStartFlowTrust(question: StartFlowTrustDto): StartFlowTrust {
  return {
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
  };
}

function toMissingAgent({
  id,
  label,
  installCommand,
}: StartCheckDto["missingAgents"][number]): MissingAgent {
  return { id, label, installCommand };
}

export function toStartCheck(check: StartCheckDto): StartCheck {
  return {
    flow: check.flow,
    refused: check.refused,
    missing: [...check.missing],
    missingAgents: check.missingAgents.map(toMissingAgent),
    secrets: check.secrets.map(toSecret),
    signIns: check.signIns.map(({ server, url, signedIn }) => ({
      server,
      url,
      signedIn,
    })),
    questions: check.questions.map(toStartQuestion),
    tools: check.tools === null ? null : toStartTools(check.tools),
    flowTrusts: check.flowTrusts.map(toStartFlowTrust),
  };
}

export function toPreparedStart(prepared: PreparedStartDto): PreparedStart {
  return {
    flow: prepared.flow,
    refused: prepared.refused,
    missing: [...prepared.missing],
    missingAgents: prepared.missingAgents.map(toMissingAgent),
    secrets: prepared.secrets.map(toSecret),
    signIns: prepared.signIns.map(({ server, url, signedIn }) => ({
      server,
      url,
      signedIn,
    })),
    questions: prepared.questions.map(toStartQuestion),
    tools: prepared.tools === null ? null : toStartTools(prepared.tools),
    flowTrusts: prepared.flowTrusts.map(toStartFlowTrust),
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
    diff: question.diff === null ? null : toScriptDiff(question.diff),
  };
}
