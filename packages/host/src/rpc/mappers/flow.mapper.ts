import { CreateFlowFileCommand } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.command";
import type { CreateFlowFileResponseDto } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.response.dto";
import { DeleteFlowCommand } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.command";
import { DiscardLocalCommand } from "@repo/core/modules/flow/commands/discard-local/discard-local.command";
import type { DiscardLocalResponseDto } from "@repo/core/modules/flow/commands/discard-local/discard-local.response.dto";
import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import { OneMoreRoundCommand } from "@repo/core/modules/flow/commands/one-more-round/one-more-round.command";
import { OpenFlowCommand } from "@repo/core/modules/flow/commands/open-flow/open-flow.command";
import type { OpenFlowResponseDto } from "@repo/core/modules/flow/commands/open-flow/open-flow.response.dto";
import { RerunStepCommand } from "@repo/core/modules/flow/commands/rerun-step/rerun-step.command";
import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import type { StepTarget as StepTargetDto } from "@repo/core/modules/flow/flow.service";
import { FindLaunchScriptQuery } from "@repo/core/modules/flow/queries/find-launch-script/find-launch-script.query";
import type { FindLaunchScriptResponseDto } from "@repo/core/modules/flow/queries/find-launch-script/find-launch-script.response.dto";
import { GetFlowDeletionQuery } from "@repo/core/modules/flow/queries/get-flow-deletion/get-flow-deletion.query";
import type { FlowDeletionResponseDto } from "@repo/core/modules/flow/queries/get-flow-deletion/get-flow-deletion.response.dto";
import { GetFlowRunStepQuery } from "@repo/core/modules/flow/queries/get-flow-run-step/get-flow-run-step.query";
import type { FlowRunStepResponseDto } from "@repo/core/modules/flow/queries/get-flow-run-step/get-flow-run-step.response.dto";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import type {
  FlowDetailResponseDto,
  LocalChangesResponseDto,
} from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import type { ListFlowGroupsResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import type { ListFlowsResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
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
import { toScriptDiff } from "@repo/host/rpc/mappers/script.mapper";
import type {
  CreateFlowFileInput,
  FindLaunchScriptInput,
  LaunchScriptFound,
  FlowFileCreated,
  FlowDeletionRead,
  FlowDefaults,
  FlowDetailRead,
  FlowGroups,
  DiscardFlowFilesInput,
  FlowIdInput,
  GetFlowInput,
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
  TrustFlowInput,
  ListFlowsInput,
  LocalChanges,
  LocalDiscarded,
  NextStepInput,
} from "@repo/sdk";

export function toListFlowsQuery(input: ListFlowsInput): ListFlowsQuery {
  return new ListFlowsQuery({
    repoId: input.repoId,
    startRef: input.startRef,
    taskId: input.taskId,
  });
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
      launchAsk: flow.launchAsk,
      inputs: flow.inputs.map(toFlowInput),
      onCheckout: flow.onCheckout,
      launchable: flow.launchable,
      problem: flow.problem,
      local:
        flow.local === null
          ? null
          : {
              files: flow.local.files,
              only: flow.local.only,
              outdated: flow.local.outdated,
              branch: flow.local.branch,
            },
      deletedLocally: flow.deletedLocally,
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

export function toGetFlowQuery(input: GetFlowInput): GetFlowQuery {
  return new GetFlowQuery({
    id: input.id,
    from: input.from,
    startRef: input.startRef,
    taskId: input.taskId,
  });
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

export function toGetFlowDeletionQuery(
  input: FlowIdInput,
): GetFlowDeletionQuery {
  return new GetFlowDeletionQuery({ id: input.id });
}

export function toFlowDeletionRead(
  files: FlowDeletionResponseDto | null,
): FlowDeletionRead {
  if (files === null) return null;
  return {
    files: files.map(({ path, change, digest }) => ({ path, change, digest })),
  };
}

export function toDeleteFlowCommand(
  input: DiscardFlowFilesInput,
): DeleteFlowCommand {
  return new DeleteFlowCommand({ id: input.id, files: input.files });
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
        chain: flow.chain.map(({ label, path }) => ({ label, path })),
        extension: flow.extension,
        launchAsk: flow.launchAsk,
        inputs: flow.inputs.map(toFlowInput),
        onCheckout: flow.onCheckout,
        launchable: flow.launchable,
        problem: flow.problem,
        local:
          flow.local === null
            ? null
            : {
                files: flow.local.files,
                only: flow.local.only,
                outdated: flow.local.outdated,
                branch: flow.local.branch,
              },
        deletedLocally: flow.deletedLocally,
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
      discarded: file.discarded,
      digest: file.digest,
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

export function toDiscardLocalCommand(
  input: DiscardFlowFilesInput,
): DiscardLocalCommand {
  return new DiscardLocalCommand({ id: input.id, files: input.files });
}

export function toLocalDiscarded(
  discarded: DiscardLocalResponseDto,
): LocalDiscarded {
  return {
    restored: discarded.restored,
    deleted: discarded.deleted,
    kept: discarded.kept,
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
    launchAsk: flow.launchAsk,
    inputs: flow.inputs.map(toFlowInput),
    onCheckout: flow.onCheckout,
    launchable: flow.launchable,
    problem: flow.problem,
    local:
      flow.local === null
        ? null
        : {
            files: flow.local.files,
            only: flow.local.only,
            outdated: flow.local.outdated,
            branch: flow.local.branch,
          },
    deletedLocally: flow.deletedLocally,
    source: flow.source === null ? null : { ...flow.source },
    localChanges:
      flow.localChanges === null ? null : toLocalChanges(flow.localChanges),
    deletable: flow.deletable,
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
    startRef: input.startRef,
    taskId: input.taskId,
  });
}

export function toFindLaunchScriptQuery(
  input: FindLaunchScriptInput,
): FindLaunchScriptQuery {
  return new FindLaunchScriptQuery({
    repoId: input.repoId,
    startRef: input.startRef,
  });
}

export function toLaunchScriptFound({
  found,
}: FindLaunchScriptResponseDto): LaunchScriptFound {
  return { found };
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
      startRef: input.startRef,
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
  toContinueStepCommand,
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
  toListTaskRunsQuery,
  toTaskRuns,
} from "@repo/host/rpc/mappers/flow-task-runs.mapper";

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

export { toStartCheck } from "@repo/host/rpc/mappers/start-check.mapper";

export {
  toPrepareStepTestQuery,
  toStepTestPreparedRead,
  toTrustStepTestCommand,
} from "@repo/host/rpc/mappers/flow-step-test.mapper";
