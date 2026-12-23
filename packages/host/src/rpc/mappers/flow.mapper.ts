import { CreateFlowFileCommand } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.command";
import type { CreateFlowFileResponseDto } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.response.dto";
import { DiscardLocalCommand } from "@repo/core/modules/flow/commands/discard-local/discard-local.command";
import type { DiscardLocalResponseDto } from "@repo/core/modules/flow/commands/discard-local/discard-local.response.dto";
import { DiscardNewFlowCommand } from "@repo/core/modules/flow/commands/discard-new-flow/discard-new-flow.command";
import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import { OneMoreRoundCommand } from "@repo/core/modules/flow/commands/one-more-round/one-more-round.command";
import { OpenFlowCommand } from "@repo/core/modules/flow/commands/open-flow/open-flow.command";
import type { OpenFlowResponseDto } from "@repo/core/modules/flow/commands/open-flow/open-flow.response.dto";
import { RerunStepCommand } from "@repo/core/modules/flow/commands/rerun-step/rerun-step.command";
import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import type {
  StartCheck as StartCheckDto,
  StepTarget as StepTargetDto,
} from "@repo/core/modules/flow/flow.service";
import { GetFlowRunStepQuery } from "@repo/core/modules/flow/queries/get-flow-run-step/get-flow-run-step.query";
import type { FlowRunStepResponseDto } from "@repo/core/modules/flow/queries/get-flow-run-step/get-flow-run-step.response.dto";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import type {
  FlowDetailResponseDto,
  LocalChangesResponseDto,
} from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { GetNewFlowQuery } from "@repo/core/modules/flow/queries/get-new-flow/get-new-flow.query";
import type { NewFlowResponseDto } from "@repo/core/modules/flow/queries/get-new-flow/get-new-flow.response.dto";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import type { ListFlowGroupsResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import type { ListFlowsResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import { ListTaskRunsQuery } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.query";
import type { ListTaskRunsResponseDto } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import { toTaskOutput } from "@repo/host/rpc/mappers/flow-output.mapper";
import {
  toAnswerStepCommand,
  toApproveStepCommand,
  toRejectStepCommand,
} from "@repo/host/rpc/mappers/flow-run-step.mapper";
import {
  toFlowRun,
  toFlowRunRead,
} from "@repo/host/rpc/mappers/flow-run.mapper";
import {
  toFlowStep,
  toProblemPlace,
} from "@repo/host/rpc/mappers/flow-step.mapper";
import {
  toGetStepsOfRunQuery,
  toStepsOfRun,
  toSessionTarget,
  toStepRunTarget,
} from "@repo/host/rpc/mappers/flow-steps-of-run.mapper";
import { toTaskRunStep } from "@repo/host/rpc/mappers/flow-sub-flow.mapper";
import { toScriptDiff } from "@repo/host/rpc/mappers/script.mapper";
import type {
  CreateFlowFileInput,
  FlowFileCreated,
  NewFlowRead,
  FlowDefaults,
  FlowDetailRead,
  FlowGroups,
  FlowIdInput,
  FlowList,
  FlowOpened,
  FlowProblemDetail,
  FlowRunInput,
  FlowRunStepRead,
  FlowInput,
  FlowTrusted,
  StepRerun,
  PrepareFlowInput,
  RunStepInput,
  StartCheck,
  TrustFlowInput,
  ListFlowsInput,
  LocalChanges,
  LocalDiscarded,
  NextStepInput,
  TaskRuns,
  TaskRunsInput,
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

export function toRerunStepCommand(input: RunStepInput): RerunStepCommand {
  return new RerunStepCommand({ runId: input.runId, seq: input.seq });
}

export function toOneMoreRoundCommand(
  input: RunStepInput,
): OneMoreRoundCommand {
  return new OneMoreRoundCommand({ runId: input.runId, seq: input.seq });
}

export function toStepRerun(target: StepTargetDto | null): StepRerun {
  return {
    target:
      target === null
        ? null
        : target.kind === "session"
          ? toSessionTarget(target)
          : toStepRunTarget(target),
  };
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
      local:
        flow.local === null
          ? null
          : {
              files: flow.local.files,
              only: flow.local.only,
              branch: flow.local.branch,
            },
    })),
  };
}

export function toListTaskRunsQuery(input: TaskRunsInput): ListTaskRunsQuery {
  return new ListTaskRunsQuery({ taskIds: input.taskIds });
}

export function toTaskRuns(read: ListTaskRunsResponseDto): TaskRuns {
  return {
    runs: read.runs.map((run) => ({
      taskId: run.taskId,
      runId: run.runId,
      flowName: run.flowName,
      number: run.number,
      keptFrom: run.keptFrom,
      numbered: run.numbered,
      status: run.status,
      stepIndex: run.stepIndex,
      stepCount: run.stepCount,
      steps: run.steps.map(toTaskRunStep),
      outputs: run.outputs.map(toTaskOutput),
      agent: run.agent,
    })),
  };
}

export function toGetFlowRunStepQuery(
  input: RunStepInput,
): GetFlowRunStepQuery {
  return new GetFlowRunStepQuery({ runId: input.runId, seq: input.seq });
}

export function toFlowRunStepRead(
  read: FlowRunStepResponseDto | null,
): FlowRunStepRead {
  if (read === null) {
    return null;
  }
  return { run: toFlowRun(read.run), seq: read.seq, taskId: read.taskId };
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

export function toCreateFlowFileCommand(
  input: CreateFlowFileInput,
): CreateFlowFileCommand {
  return new CreateFlowFileCommand({
    repoId: input.repoId,
    level: input.level,
    name: input.name,
  });
}

export function toFlowFileCreated(
  created: CreateFlowFileResponseDto,
): FlowFileCreated {
  return { id: created.id, opened: toFlowOpened(created.opened) };
}

export function toGetNewFlowQuery(input: FlowIdInput): GetNewFlowQuery {
  return new GetNewFlowQuery({ id: input.id });
}

export function toNewFlowRead(flow: NewFlowResponseDto | null): NewFlowRead {
  if (flow === null) return null;
  return {
    id: flow.id,
    name: flow.name,
    path: flow.path,
    request: flow.request,
    taskId: flow.taskId,
    sessionId: flow.sessionId,
  };
}

export function toDiscardNewFlowCommand(
  input: FlowIdInput,
): DiscardNewFlowCommand {
  return new DiscardNewFlowCommand({ id: input.id });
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
        inputCount: flow.inputCount,
        chain: flow.chain,
        extension: flow.extension,
        launchable: flow.launchable,
        problem: flow.problem,
        local:
          flow.local === null
            ? null
            : {
                files: flow.local.files,
                only: flow.local.only,
                branch: flow.local.branch,
              },
        isNew: flow.isNew,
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

export function toFlowInput(
  input: FlowDetailResponseDto["inputs"][number],
): FlowInput {
  return {
    name: input.name,
    types: [...input.types],
    required: input.required,
    default: input.default,
    label: input.label,
    description: input.description,
    options: [...input.options],
    many: input.many,
    min: input.min,
    max: input.max,
    suggests: input.suggests,
    strict: input.strict,
    secret: input.secret,
    items: input.items,
    budget: input.budget,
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

function toLocalChanges(changes: LocalChangesResponseDto): LocalChanges {
  return {
    files: changes.files.map((file) => ({
      path: file.path,
      change: file.change,
      diff: file.diff === null ? null : toScriptDiff(file.diff),
    })),
    stepCount: changes.stepCount,
    problem: changes.problem,
    problemDetail:
      changes.problemDetail === null
        ? null
        : toFlowProblemDetail(changes.problemDetail),
  };
}

export function toDiscardLocalCommand(input: FlowIdInput): DiscardLocalCommand {
  return new DiscardLocalCommand({ id: input.id });
}

export function toLocalDiscarded(
  discarded: DiscardLocalResponseDto,
): LocalDiscarded {
  return { restored: discarded.restored, deleted: discarded.deleted };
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
    local:
      flow.local === null
        ? null
        : {
            files: flow.local.files,
            only: flow.local.only,
            branch: flow.local.branch,
          },
    source: flow.source === null ? null : { ...flow.source },
    localChanges:
      flow.localChanges === null ? null : toLocalChanges(flow.localChanges),
    label: flow.label,
    path: flow.path,
    defaults: toFlowDefaults(flow.defaults),
    inputs: flow.inputs.map(toFlowInput),
    steps: flow.steps.map(toFlowStep),
    problemDetail:
      flow.problemDetail === null
        ? null
        : toFlowProblemDetail(flow.problemDetail),
  };
}

export function toPrepareFlowQuery(input: PrepareFlowInput): PrepareFlowQuery {
  return new PrepareFlowQuery({
    repoId: input.repoId,
    prompt: input.prompt,
    inputs: input.inputs === null ? null : { ...input.inputs },
    from: input.from,
    choices: {
      model: input.model,
      effort: input.effort,
      permissionMode: input.permissionMode,
      fastMode: input.fastMode,
    },
    taskId: input.taskId,
  });
}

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
    questions: check.questions.map((question) => ({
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
    })),
  };
}

export function toTrustFlowScriptsCommand(
  input: TrustFlowInput,
): TrustFlowScriptsCommand {
  return new TrustFlowScriptsCommand({
    start: {
      repoId: input.repoId,
      prompt: input.prompt,
      inputs: input.inputs === null ? null : { ...input.inputs },
      from: input.from,
      choices: {
        model: input.model,
        effort: input.effort,
        permissionMode: input.permissionMode,
        fastMode: input.fastMode,
      },
      taskId: input.taskId,
    },
    questions: input.questions,
  });
}

export function toFlowTrusted(trusted: number): FlowTrusted {
  return { trusted };
}

export {
  toFlowSuggested,
  toSuggestFlowInputCommand,
  toSuggestTrusted,
  toTrustSuggestScriptCommand,
} from "@repo/host/rpc/mappers/flow-suggest.mapper";

export {
  toFlowChangesRead,
  toGetFlowChangesQuery,
} from "@repo/host/rpc/mappers/flow-step.mapper";

export {
  toGetRunAgainQuery,
  toRunAgainView,
  toPrepareRunAgainQuery,
  toRunFlowAgainCommand,
  toTrustRunAgainCommand,
} from "@repo/host/rpc/mappers/flow-run-again.mapper";

export {
  toPauseRunCommand,
  toPrepareStepQuery,
  toRestartRunCommand,
  toResumeRunCommand,
  toSkipStepCommand,
  toStopRunCommand,
  toTrustStepCommand,
} from "@repo/host/rpc/mappers/flow-run-control.mapper";

export { toLeaveLaneOutCommand } from "@repo/host/rpc/mappers/leave-lane-out.mapper";

export {
  toGetWorkflowPhasesQuery,
  toWorkflowPhases,
} from "@repo/host/rpc/mappers/flow-run-step.mapper";

export {
  toEnterStepOutputCommand,
  toStepHandled,
} from "@repo/host/rpc/mappers/flow-output.mapper";

export {
  toAnswerStepCommand,
  toApproveStepCommand,
  toFlowRun,
  toFlowRunRead,
  toGetStepsOfRunQuery,
  toRejectStepCommand,
  toStepsOfRun,
  toSessionTarget,
  toStepRunTarget,
};
