import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import {
  GetRunAgainQuery,
  type GetRunAgainResult,
} from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import type {
  RunAgainInput,
  RunAgainPreview,
  RunAgainView,
  StartRunAgainInput,
  TrustRunAgainInput,
} from "@repo/sdk";

export function toGetRunAgainQuery(input: RunAgainPreview): GetRunAgainQuery {
  return new GetRunAgainQuery({ runId: input.runId, from: input.from });
}

export function toRunAgainView(read: GetRunAgainResult): RunAgainView {
  return {
    runId: read.runId,
    taskId: read.taskId,
    flowId: read.flowId,
    flowName: read.flowName,
    number: read.number,
    from: read.from,
    level: read.level,
    source: read.source,
    commitBefore: read.commitBefore,
    commitAfter: read.commitAfter,
    refused: read.refused,
    rows: read.rows.map((row) => ({
      stepId: row.stepId,
      kept: row.kept,
      reason: row.reason,
    })),
    flowGone: read.flowGone,
    unchanged: read.unchanged,
    changed: read.changed,
    inWorktree: read.inWorktree,
    code:
      read.code === null
        ? null
        : {
            current: read.code.current,
            branch: read.code.branch,
            start: read.code.start,
            checkpoints: [...read.code.checkpoints],
            blocked: read.code.blocked,
          },
    ab:
      read.ab === null
        ? null
        : {
            stepId: read.ab.stepId,
            input: read.ab.input,
            starts: [...read.ab.starts],
            variants: read.ab.variants.map((variant) => ({
              value: variant.value,
              label: variant.label,
              ran: variant.ran,
            })),
            goal: read.ab.goal,
          },
    otherLabels: read.otherLabels.map((label) => ({
      key: label.key,
      own: label.own,
      task: label.task,
      needsOwnTask: label.needsOwnTask,
    })),
    newTask: {
      repoId: read.newTask.repoId,
      prompt: read.newTask.prompt,
      inputs: read.newTask.inputs,
      from: read.newTask.from,
      choices: {
        model: read.newTask.choices.model,
        effort: read.newTask.choices.effort,
        permissionMode: read.newTask.choices.permissionMode,
        fastMode: read.newTask.choices.fastMode,
      },
      stepsAgent: read.newTask.stepsAgent,
      agents: [...read.newTask.agents],
      onCheckout: read.newTask.onCheckout,
      secrets: [...read.newTask.secrets],
    },
  };
}

export function toRunFlowAgainCommand(
  input: StartRunAgainInput,
): RunFlowAgainCommand {
  return new RunFlowAgainCommand({
    runId: input.runId,
    from: input.from,
    ab:
      input.ab === null
        ? null
        : {
            from: input.ab.from,
            goal: input.ab.goal,
            variants: input.ab.variants.map((variant) => ({
              value: variant.value,
              checked: variant.checked,
            })),
          },
    withoutTools: input.withoutTools,
    askToolsOf: input.askToolsOf,
  });
}

export function toPrepareRunAgainQuery(input: RunAgainInput): PrepareFlowQuery {
  return new PrepareFlowQuery({
    runId: input.runId,
    from: input.from,
    ab: input.ab,
  });
}

export function toTrustRunAgainCommand(
  input: TrustRunAgainInput,
): TrustFlowScriptsCommand {
  return new TrustFlowScriptsCommand({
    start: { runId: input.runId, from: input.from, ab: input.ab },
    questions: input.questions,
    tools: input.tools,
    flowTrusts: input.flowTrusts,
  });
}
