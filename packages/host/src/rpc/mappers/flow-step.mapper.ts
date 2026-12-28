import { GetFlowChangesQuery } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.query";
import type {
  FlowChangesResponseDto,
  FlowComparisonResponseDto,
} from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.response.dto";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { toScriptDiff } from "@repo/host/rpc/mappers/script.mapper";
import type {
  FlowChangesRead,
  FlowComparison,
  FlowChangesInput,
  FlowStep,
  ProblemPlace,
} from "@repo/sdk";

export function toFlowStep(
  step: FlowDetailResponseDto["steps"][number],
): FlowStep {
  return {
    id: step.id,
    kind: step.kind,
    next: step.next.map(({ answer, to }) => ({ answer, to })),
    skill: step.skill,
    args: step.args,
    takesLaunchText: step.takesLaunchText,
    description: step.description,
    transition: step.transition,
    agent: step.agent,
    model: step.model,
    effort: step.effort,
    problem: step.problem,
    place: step.place === null ? null : toProblemPlace(step.place),
    with: step.with === null ? null : { ...step.with },
    arguments: step.arguments === null ? null : [...step.arguments],
    tools: [...step.tools],
    confirm: step.confirm,
  };
}

export function toProblemPlace(
  place: NonNullable<
    NonNullable<FlowDetailResponseDto["problemDetail"]>["place"]
  >,
): ProblemPlace {
  return {
    line: place.line,
    column: place.column,
    excerpt: place.excerpt.map(({ number, text, mark }) => ({
      number,
      text,
      mark: mark === null ? null : { start: mark.start, end: mark.end },
    })),
  };
}

export function toGetFlowChangesQuery(
  input: FlowChangesInput,
): GetFlowChangesQuery {
  return new GetFlowChangesQuery({ id: input.id, taskId: input.taskId });
}

export function toFlowChangesRead(
  changes: FlowChangesResponseDto | null,
): FlowChangesRead {
  if (changes === null) return null;
  return {
    baseRef: changes.baseRef,
    base: changes.base === null ? null : toFlowComparison(changes.base),
    sinceRequest:
      changes.sinceRequest === null
        ? null
        : toFlowComparison(changes.sinceRequest),
  };
}

function toFlowComparison(
  comparison: FlowComparisonResponseDto,
): FlowComparison {
  return {
    trustTools: comparison.trustTools,
    steps: comparison.steps.map((step) => ({
      ...toFlowStep({ ...step, next: [] }),
      change: step.change,
      linkChanged: step.linkChanged,
      next: step.next.map(({ answer, to, change }) => ({ answer, to, change })),
      diff: toScriptDiff(step.diff),
    })),
    count: {
      added: comparison.count.added,
      changed: comparison.count.changed,
      removed: comparison.count.removed,
      linksChanged: comparison.count.linksChanged,
    },
  };
}
