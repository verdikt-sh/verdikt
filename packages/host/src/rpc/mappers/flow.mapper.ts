import { EnterStepOutputCommand } from "@repo/core/modules/flow/commands/enter-step-output/enter-step-output.command";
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
import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import type { ListFlowGroupsResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import type { ListFlowsResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import { ListTaskRunsQuery } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.query";
import type { ListTaskRunsResponseDto } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import {
  toGetStepsOfRunQuery,
  toStepsOfRun,
  toSessionTarget,
  toStepRunTarget,
} from "@repo/host/rpc/mappers/flow-steps-of-run.mapper";
import type {
  EnterOutputInput,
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
  FlowRunScriptStep,
  FlowRunSkillStep,
  FlowRunStepRead,
  FlowInput,
  FlowStep,
  FlowTrusted,
  StepHandled,
  AnswerStop,
  LimitStop,
  StepRerun,
  PrepareFlowInput,
  RunStepInput,
  StartCheck,
  TrustFlowInput,
  ListFlowsInput,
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

export function toEnterStepOutputCommand(
  input: EnterOutputInput,
): EnterStepOutputCommand {
  return new EnterStepOutputCommand({
    runId: input.runId,
    seq: input.seq,
    key: input.key,
    value: input.value,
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

export function toStepHandled(handled: boolean): StepHandled {
  return { handled };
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
      draft: flow.draft,
    })),
  };
}

export function toFlowRunSkillStep(
  step: Extract<FlowRunResponseDto["steps"][number], { kind: "skill" }>,
): FlowRunSkillStep {
  return {
    kind: "skill",
    skill: step.skill,
    args: step.args,
    prompt: step.prompt,
    transition: step.transition,
    status: step.status,
    round: step.round,
  };
}

export function toFlowRunScriptStep(
  step: Extract<FlowRunResponseDto["steps"][number], { kind: "script" }>,
): FlowRunScriptStep {
  return {
    kind: "script",
    id: step.id,
    path: step.path,
    transition: step.transition,
    outputs: step.outputs,
    status: step.status,
    round: step.round,
  };
}

export function toAnswerStop(
  stop: Extract<NonNullable<FlowRunResponseDto["stop"]>, { kind: "answer" }>,
): AnswerStop {
  return { kind: "answer", answer: stop.answer };
}

export function toLimitStop(
  stop: Extract<NonNullable<FlowRunResponseDto["stop"]>, { kind: "limit" }>,
): LimitStop {
  return { kind: "limit", max: stop.max, target: stop.target };
}

export function toFlowRun(run: FlowRunResponseDto): FlowRun {
  return {
    runId: run.runId,
    status: run.status,
    flowName: run.flowName,
    steps: run.steps.map((step) =>
      step.kind === "script"
        ? toFlowRunScriptStep(step)
        : toFlowRunSkillStep(step),
    ),
    seq: run.seq,
    stepIndex: run.stepIndex,
    round: run.round,
    missing: [...run.missing],
    stop:
      run.stop === null
        ? null
        : run.stop.kind === "answer"
          ? toAnswerStop(run.stop)
          : toLimitStop(run.stop),
    done: run.done,
    upcoming: run.upcoming,
    next:
      run.next === null
        ? null
        : run.next.kind === "session"
          ? toSessionTarget(run.next)
          : toStepRunTarget(run.next),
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
    steps: run.steps.map((step) =>
      step.kind === "script"
        ? toFlowRunScriptStep(step)
        : toFlowRunSkillStep(step),
    ),
    seq: run.seq,
    stepIndex: run.stepIndex,
    round: run.round,
    missing: [...run.missing],
    stop:
      run.stop === null
        ? null
        : run.stop.kind === "answer"
          ? toAnswerStop(run.stop)
          : toLimitStop(run.stop),
    done: run.done,
    upcoming: run.upcoming,
    next:
      run.next === null
        ? null
        : run.next.kind === "session"
          ? toSessionTarget(run.next)
          : toStepRunTarget(run.next),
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
      status: run.status,
      stepIndex: run.stepIndex,
      stepCount: run.stepCount,
      steps: run.steps.map((step) => ({
        seq: step.seq,
        stepId: step.stepId,
        round: step.round,
        looped: step.looped,
        status: step.status,
        target:
          step.target.kind === "session"
            ? toSessionTarget(step.target)
            : toStepRunTarget(step.target),
        item: step.item,
      })),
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
  };
}

export function toFlowStep(
  step: FlowDetailResponseDto["steps"][number],
): FlowStep {
  return {
    id: step.id,
    kind: step.kind,
    next: step.next.map(({ answer, to }) => ({ answer, to })),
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
    source: flow.source === null ? null : { ...flow.source },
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
    choices: {
      model: input.model,
      effort: input.effort,
      permissionMode: input.permissionMode,
      fastMode: input.fastMode,
    },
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
    repoId: input.repoId,
    prompt: input.prompt,
    inputs: input.inputs === null ? null : { ...input.inputs },
    choices: {
      model: input.model,
      effort: input.effort,
      permissionMode: input.permissionMode,
      fastMode: input.fastMode,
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

export { toGetStepsOfRunQuery, toStepsOfRun, toSessionTarget, toStepRunTarget };
