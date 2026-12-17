import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import { OpenFlowCommand } from "@repo/core/modules/flow/commands/open-flow/open-flow.command";
import type { OpenFlowResponseDto } from "@repo/core/modules/flow/commands/open-flow/open-flow.response.dto";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import type { ListFlowGroupsResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import type { ListFlowsResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import type {
  FlowDefaults,
  FlowDetailRead,
  FlowGroups,
  FlowIdInput,
  FlowList,
  FlowOpened,
  FlowProblemDetail,
  ProblemPlace,
  FlowRun,
  FlowRunInput,
  FlowRunRead,
  FlowRunStep,
  FlowStep,
  ListFlowsInput,
  NextStepInput,
} from "@repo/sdk";

export function toListFlowsQuery(input: ListFlowsInput): ListFlowsQuery {
  return new ListFlowsQuery({ repoId: input.repoId });
}

export function toGetFlowRunQuery(input: FlowRunInput): GetFlowRunQuery {
  return new GetFlowRunQuery({ sessionId: input.sessionId });
}

export function toNextStepCommand(input: NextStepInput): NextStepCommand {
  return new NextStepCommand({
    sessionId: input.sessionId,
    fromStep: input.fromStep,
  });
}

export function toFlowList(list: ListFlowsResponseDto): FlowList {
  return {
    flows: list.flows.map((flow) => ({
      id: flow.id,
      token: flow.token,
      name: flow.name,
      description: flow.description,
      level: flow.level,
      repoPath: flow.repoPath,
      stepCount: flow.stepCount,
      launchable: flow.launchable,
      problem: flow.problem,
      draft: flow.draft,
    })),
  };
}

function toFlowRunStep({
  skill,
  args,
  prompt,
  transition,
}: FlowRunResponseDto["steps"][number]): FlowRunStep {
  return { skill, args, prompt, transition };
}

export function toFlowRun(run: FlowRunResponseDto): FlowRun {
  return {
    runId: run.runId,
    status: run.status,
    flowName: run.flowName,
    steps: run.steps.map(toFlowRunStep),
    stepIndex: run.stepIndex,
    done: run.done,
    nextSessionId: run.nextSessionId,
  };
}

export function toFlowRunRead(run: FlowRunResponseDto | null): FlowRunRead {
  if (run === null) {
    return null;
  }
  return {
    runId: run.runId,
    status: run.status,
    flowName: run.flowName,
    steps: run.steps.map(toFlowRunStep),
    stepIndex: run.stepIndex,
    done: run.done,
    nextSessionId: run.nextSessionId,
  };
}

export function toListFlowGroupsQuery(): ListFlowGroupsQuery {
  return new ListFlowGroupsQuery();
}

export function toGetFlowQuery(input: FlowIdInput): GetFlowQuery {
  return new GetFlowQuery({ id: input.id });
}

export function toOpenFlowCommand(input: FlowIdInput): OpenFlowCommand {
  return new OpenFlowCommand({ id: input.id });
}

export function toFlowOpened(opened: OpenFlowResponseDto): FlowOpened {
  return { name: opened.name, shown: opened.shown };
}

export function toFlowGroups(list: ListFlowGroupsResponseDto): FlowGroups {
  return {
    groups: list.groups.map((group) => ({
      kind: group.kind,
      repoPath: group.repoPath,
      label: group.label,
      path: group.path,
      flows: group.flows.map((flow) => ({
        id: flow.id,
        token: flow.token,
        name: flow.name,
        description: flow.description,
        level: flow.level,
        repoPath: flow.repoPath,
        stepCount: flow.stepCount,
        chain: flow.chain,
        extension: flow.extension,
        launchable: flow.launchable,
        problem: flow.problem,
        draft: flow.draft,
      })),
    })),
  };
}

export function toFlowDefaults(
  defaults: FlowDetailResponseDto["defaults"],
): FlowDefaults {
  return {
    model: defaults.model,
    effort: defaults.effort,
    permissions: defaults.permissions,
  };
}

export function toFlowStep(
  step: FlowDetailResponseDto["steps"][number],
): FlowStep {
  return {
    skill: step.skill,
    args: step.args,
    description: step.description,
    transition: step.transition,
    model: step.model,
    effort: step.effort,
    problem: step.problem,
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

export function toFlowProblemDetail(
  problem: NonNullable<FlowDetailResponseDto["problemDetail"]>,
): FlowProblemDetail {
  return {
    reason: problem.reason,
    files: [...problem.files],
    place: problem.place === null ? null : toProblemPlace(problem.place),
  };
}

export function toFlowDetailRead(
  flow: FlowDetailResponseDto | null,
): FlowDetailRead {
  if (flow === null) return null;
  return {
    id: flow.id,
    token: flow.token,
    name: flow.name,
    description: flow.description,
    level: flow.level,
    repoPath: flow.repoPath,
    stepCount: flow.stepCount,
    launchable: flow.launchable,
    problem: flow.problem,
    draft: flow.draft,
    editUrl: flow.editUrl,
    source: flow.source === null ? null : { ...flow.source },
    label: flow.label,
    path: flow.path,
    defaults: toFlowDefaults(flow.defaults),
    steps: flow.steps.map(toFlowStep),
    problemDetail:
      flow.problemDetail === null
        ? null
        : toFlowProblemDetail(flow.problemDetail),
  };
}
