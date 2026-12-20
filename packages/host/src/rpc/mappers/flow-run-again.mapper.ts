import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import {
  GetRunAgainQuery,
  type GetRunAgainResult,
} from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import type { RunAgainInput, RunAgainTarget, RunAgainView } from "@repo/sdk";

export function toGetRunAgainQuery(input: RunAgainTarget): GetRunAgainQuery {
  return new GetRunAgainQuery({ runId: input.runId, from: input.from });
}

export function toRunAgainView(read: GetRunAgainResult): RunAgainView {
  return {
    runId: read.runId,
    flowId: read.flowId,
    flowName: read.flowName,
    number: read.number,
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
  };
}

export function toRunFlowAgainCommand(
  input: RunAgainInput,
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
  });
}
