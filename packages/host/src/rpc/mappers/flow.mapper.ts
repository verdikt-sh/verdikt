import { EnterStepOutputCommand } from "@repo/core/modules/flow/commands/enter-step-output/enter-step-output.command";
import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import { OpenFlowCommand } from "@repo/core/modules/flow/commands/open-flow/open-flow.command";
import type { OpenFlowResponseDto } from "@repo/core/modules/flow/commands/open-flow/open-flow.response.dto";
import { RerunStepCommand } from "@repo/core/modules/flow/commands/rerun-step/rerun-step.command";
import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import { TrustSuggestScriptCommand } from "@repo/core/modules/flow/commands/trust-suggest-script/trust-suggest-script.command";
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
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import { SuggestFlowInputCommand } from "@repo/core/modules/script/commands/suggest-flow-input/suggest-flow-input.command";
import type { SuggestFlowInputResponseDto } from "@repo/core/modules/script/commands/suggest-flow-input/suggest-flow-input.response.dto";
import type {
  EnterOutputInput,
  FailedAnswer,
  FlowDefaults,
  FlowSuggested,
  SuggestedAnswer,
  SuggestInput,
  SuggestTrusted,
  TrustSuggestInput,
  UntrustedAnswer,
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
  FlowStep,
  FlowTrusted,
  StepHandled,
  StepRerun,
  PrepareFlowInput,
  RunStepInput,
  SessionTarget,
  StartCheck,
  StepRunTarget,
  TrustFlowInput,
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
  };
}

export function toSessionTarget(
  next: Extract<StepTargetDto, { kind: "session" }>,
): SessionTarget {
  return { kind: "session", sessionId: next.sessionId };
}

export function toStepRunTarget(
  next: Extract<StepTargetDto, { kind: "step" }>,
): StepRunTarget {
  return { kind: "step", runId: next.runId, seq: next.seq };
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
    stepIndex: run.stepIndex,
    missing: [...run.missing],
    done: run.done,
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
    stepIndex: run.stepIndex,
    missing: [...run.missing],
    done: run.done,
    next:
      run.next === null
        ? null
        : run.next.kind === "session"
          ? toSessionTarget(run.next)
          : toStepRunTarget(run.next),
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

export function toPrepareFlowQuery(input: PrepareFlowInput): PrepareFlowQuery {
  return new PrepareFlowQuery({
    repoId: input.repoId,
    prompt: input.prompt,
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
    refused: check.refused,
    missing: [...check.missing],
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

export function toSuggestFlowInputCommand(
  input: SuggestInput,
): SuggestFlowInputCommand {
  return new SuggestFlowInputCommand({
    repoId: input.repoId,
    flow: input.flow,
    input: input.input,
    query: input.query,
  });
}

export function toTrustSuggestScriptCommand(
  input: TrustSuggestInput,
): TrustSuggestScriptCommand {
  return new TrustSuggestScriptCommand({
    repoId: input.repoId,
    flow: input.flow,
    input: input.input,
    fingerprint: input.fingerprint,
  });
}

type AnswerOf<K extends SuggestFlowInputResponseDto["kind"]> = Extract<
  SuggestFlowInputResponseDto,
  { kind: K }
>;

function toSuggestedAnswer(answer: AnswerOf<"suggestions">): SuggestedAnswer {
  return {
    kind: "suggestions",
    suggestions: answer.suggestions.map((suggestion) => ({
      value: suggestion.value,
      label: suggestion.label,
      url: suggestion.url,
    })),
  };
}

function toUntrustedAnswer(answer: AnswerOf<"untrusted">): UntrustedAnswer {
  return {
    kind: "untrusted",
    script: answer.script,
    reason: answer.reason,
    fingerprint: answer.fingerprint,
    content: answer.content,
  };
}

function toFailedAnswer(answer: AnswerOf<"failed">): FailedAnswer {
  return { kind: "failed", reason: answer.reason };
}

export function toFlowSuggested(
  answer: SuggestFlowInputResponseDto | null,
): FlowSuggested {
  return {
    answer:
      answer === null
        ? null
        : answer.kind === "suggestions"
          ? toSuggestedAnswer(answer)
          : answer.kind === "untrusted"
            ? toUntrustedAnswer(answer)
            : toFailedAnswer(answer),
  };
}

export function toSuggestTrusted(trusted: boolean): SuggestTrusted {
  return { trusted };
}
