import { CreateFlowCommand } from "@repo/core/modules/flow/commands/create-flow/create-flow.command";
import type { CreateFlowResponseDto } from "@repo/core/modules/flow/commands/create-flow/create-flow.response.dto";
import { EditFlowCommand } from "@repo/core/modules/flow/commands/edit-flow/edit-flow.command";
import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import type { ListFlowGroupsResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import type { ListFlowsResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import type {
  CreatedFlow,
  EditFlowInput,
  FlowDefaults,
  FlowDetail,
  FlowDetailRead,
  FlowGroups,
  FlowIdInput,
  FlowList,
  FlowRun,
  FlowRunInput,
  FlowRunRead,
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
    })),
  };
}

export function toFlowRun(run: FlowRunResponseDto): FlowRun {
  return {
    flowName: run.flowName,
    steps: run.steps.map(({ skill, transition }) => ({ skill, transition })),
    stepIndex: run.stepIndex,
    done: run.done,
  };
}

export function toFlowRunRead(run: FlowRunResponseDto | null): FlowRunRead {
  if (run === null) {
    return null;
  }
  return {
    flowName: run.flowName,
    steps: run.steps.map(({ skill, transition }) => ({ skill, transition })),
    stepIndex: run.stepIndex,
    done: run.done,
  };
}

export function toListFlowGroupsQuery(): ListFlowGroupsQuery {
  return new ListFlowGroupsQuery();
}

export function toGetFlowQuery(input: FlowIdInput): GetFlowQuery {
  return new GetFlowQuery({ id: input.id });
}

export function toCreateFlowCommand(): CreateFlowCommand {
  return new CreateFlowCommand();
}

export function toEditFlowCommand(input: EditFlowInput): EditFlowCommand {
  return new EditFlowCommand({ id: input.id, edit: input.edit });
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
        launchable: flow.launchable,
        problem: flow.problem,
      })),
    })),
  };
}

export function toCreatedFlow(created: CreateFlowResponseDto): CreatedFlow {
  return { id: created.id };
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
    description: step.description,
    transition: step.transition,
    model: step.model,
    effort: step.effort,
    problem: step.problem,
  };
}

export function toFlowDetail(flow: FlowDetailResponseDto): FlowDetail {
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
    editable: flow.editable,
    editUrl: flow.editUrl,
    label: flow.label,
    path: flow.path,
    defaults: toFlowDefaults(flow.defaults),
    steps: flow.steps.map(toFlowStep),
    allowedSkills: flow.allowedSkills.map(({ name, description }) => ({
      name,
      description,
    })),
  };
}

export function toFlowDetailRead(
  flow: FlowDetailResponseDto | null,
): FlowDetailRead {
  if (flow === null) {
    return null;
  }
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
    editable: flow.editable,
    editUrl: flow.editUrl,
    label: flow.label,
    path: flow.path,
    defaults: toFlowDefaults(flow.defaults),
    steps: flow.steps.map(toFlowStep),
    allowedSkills: flow.allowedSkills.map(({ name, description }) => ({
      name,
      description,
    })),
  };
}
