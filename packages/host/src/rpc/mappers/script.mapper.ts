import { DeclineScriptCommand } from "@repo/core/modules/script/commands/decline-script/decline-script.command";
import { RefreshStepOutputCommand } from "@repo/core/modules/script/commands/refresh-step-output/refresh-step-output.command";
import type {
  OutputStateResponseDto as OutputStateDto,
  RefreshStepOutputResponseDto,
} from "@repo/core/modules/script/commands/refresh-step-output/refresh-step-output.response.dto";
import { RevokeTrustCommand } from "@repo/core/modules/script/commands/revoke-trust/revoke-trust.command";
import { RunScriptCommand } from "@repo/core/modules/script/commands/run-script/run-script.command";
import { StopScriptCommand } from "@repo/core/modules/script/commands/stop-script/stop-script.command";
import { TestStepCommand } from "@repo/core/modules/script/commands/test-step/test-step.command";
import type { TestStepResponseDto } from "@repo/core/modules/script/commands/test-step/test-step.response.dto";
import { TrustScriptCommand } from "@repo/core/modules/script/commands/trust-script/trust-script.command";
import { GetScriptRunQuery } from "@repo/core/modules/script/queries/get-script-run/get-script-run.query";
import type { GetScriptRunResponseDto } from "@repo/core/modules/script/queries/get-script-run/get-script-run.response.dto";
import { GetStepScriptRunQuery } from "@repo/core/modules/script/queries/get-step-script-run/get-step-script-run.query";
import type { GetStepScriptRunResponseDto } from "@repo/core/modules/script/queries/get-step-script-run/get-step-script-run.response.dto";
import { GetStepTestQuery } from "@repo/core/modules/script/queries/get-step-test/get-step-test.query";
import type { GetStepTestResponseDto } from "@repo/core/modules/script/queries/get-step-test/get-step-test.response.dto";
import { ListStepScriptRunsQuery } from "@repo/core/modules/script/queries/list-step-script-runs/list-step-script-runs.query";
import type { ListStepScriptRunsResponseDto } from "@repo/core/modules/script/queries/list-step-script-runs/list-step-script-runs.response.dto";
import { ListTrustedReposQuery } from "@repo/core/modules/script/queries/list-trusted-repos/list-trusted-repos.query";
import type { ListTrustedReposResponseDto } from "@repo/core/modules/script/queries/list-trusted-repos/list-trusted-repos.response.dto";
import type { ScriptDiff as TrustScriptDiff } from "@repo/core/modules/trust/trust.service";
import type {
  OutputRefreshAnswer,
  OutputRefreshed,
  OutputState,
  RefreshOutputInput,
  RevokeTrustInput,
  ScriptDiff,
  ScriptInput,
  ScriptRun,
  ScriptDone,
  StepScriptInput,
  StepScriptRead,
  StepScriptRuns,
  StepScriptRunsInput,
  StepTest,
  StepTestRead,
  StepTestTarget,
  TestStepInput,
  TrustedRepos,
  TrustScriptInput,
} from "@repo/sdk";

export function toScriptDiff(diff: TrustScriptDiff): ScriptDiff {
  return {
    added: diff.added,
    removed: diff.removed,
    lines: diff.lines.map((line) => ({
      change: line.change,
      before: line.before,
      after: line.after,
      text: line.text,
    })),
  };
}

type StateAnswerDto = Extract<RefreshStepOutputResponseDto, { kind: "state" }>;
type FailedAnswerDto = Extract<
  RefreshStepOutputResponseDto,
  { kind: "failed" }
>;

export function toGetScriptRunQuery(input: ScriptInput): GetScriptRunQuery {
  return new GetScriptRunQuery({
    taskId: input.taskId,
    script: input.script,
  });
}

export function toRunScriptCommand(input: ScriptInput): RunScriptCommand {
  return new RunScriptCommand({
    taskId: input.taskId,
    script: input.script,
  });
}

export function toTrustScriptCommand(
  input: TrustScriptInput,
): TrustScriptCommand {
  return new TrustScriptCommand({
    taskId: input.taskId,
    script: input.script,
    fingerprint: input.fingerprint,
  });
}

export function toDeclineScriptCommand(
  input: ScriptInput,
): DeclineScriptCommand {
  return new DeclineScriptCommand({
    taskId: input.taskId,
    script: input.script,
  });
}

export function toStopScriptCommand(input: ScriptInput): StopScriptCommand {
  return new StopScriptCommand({
    taskId: input.taskId,
    script: input.script,
  });
}

export function toScriptRun(run: GetScriptRunResponseDto): ScriptRun {
  return {
    taskId: run.taskId,
    script: run.script,
    repoName: run.repoName,
    worktree: run.worktree,
    file: run.file,
    port: run.port,
    state: {
      runningSince: run.state.runningSince,
      status: run.state.status,
      question:
        run.state.question === null
          ? null
          : {
              kind: run.state.question.kind,
              fingerprint: run.state.question.fingerprint,
              lineCount: run.state.question.lineCount,
              content: run.state.question.content,
              diff:
                run.state.question.diff === null
                  ? null
                  : {
                      added: run.state.question.diff.added,
                      removed: run.state.question.diff.removed,
                      lines: run.state.question.diff.lines.map((line) => ({
                        change: line.change,
                        before: line.before,
                        after: line.after,
                        text: line.text,
                      })),
                    },
            },
      end:
        run.state.end === null
          ? null
          : {
              failure: run.state.end.failure,
              exitCode: run.state.end.exitCode,
              signal: run.state.end.signal,
              startedAt: run.state.end.startedAt,
              endedAt: run.state.end.endedAt,
              pathSeen: run.state.end.pathSeen,
            },
    },
    lines: run.lines.map((line) => ({
      n: line.n,
      stream: line.stream,
      text: line.text,
    })),
    dropped: run.dropped,
    next: run.next,
  };
}

export function toListTrustedReposQuery(): ListTrustedReposQuery {
  return new ListTrustedReposQuery();
}

export function toTrustedRepos(
  list: ListTrustedReposResponseDto,
): TrustedRepos {
  return {
    repos: list.repos.map((repo) => ({
      repoId: repo.repoId,
      name: repo.name,
      scripts: repo.scripts.map((trusted) => ({
        script: trusted.script,
        file: trusted.file,
      })),
      flowScripts: repo.flowScripts,
      flows: repo.flows,
      tools: repo.tools,
      mcpServers: repo.mcpServers,
    })),
    personalFlows: list.personalFlows,
    personalTools: list.personalTools,
    personalMcpServers: list.personalMcpServers,
    portRangeSize: list.portRangeSize,
  };
}

export function toRevokeTrustCommand(
  input: RevokeTrustInput,
): RevokeTrustCommand {
  return new RevokeTrustCommand({ repoId: input.repoId });
}

export function toScriptDone(_done: void): ScriptDone {
  return null;
}

export function toGetStepScriptRunQuery(
  input: StepScriptInput,
): GetStepScriptRunQuery {
  return new GetStepScriptRunQuery({
    runId: input.runId,
    seq: input.seq,
    attempt: input.attempt,
  });
}

export function toStepScriptRun(
  run: GetStepScriptRunResponseDto | null,
): StepScriptRead {
  if (run === null) {
    return null;
  }
  return {
    id: run.id,
    runId: run.runId,
    seq: run.seq,
    attempt: run.attempt,
    script: run.script,
    status: run.status,
    starting: run.starting,
    ending: run.ending,
    exitCode: run.exitCode,
    signal: run.signal,
    pathSeen: run.pathSeen,
    missingCommand: run.missingCommand,
    log: {
      lines: run.log.lines.map((line) => ({
        n: line.n,
        stream: line.stream,
        text: line.text,
      })),
      dropped: run.log.dropped,
      next: run.log.next,
    },
    diff: run.diff === null ? null : toScriptDiff(run.diff),
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    worktree: run.worktree,
    port: run.port,
  };
}

export function toListStepScriptRunsQuery(
  input: StepScriptRunsInput,
): ListStepScriptRunsQuery {
  return new ListStepScriptRunsQuery({ runId: input.runId });
}

export function toStepScriptRuns(
  read: ListStepScriptRunsResponseDto,
): StepScriptRuns {
  return {
    runs: read.runs.map((run) => ({
      seq: run.seq,
      attempt: run.attempt,
      ending: run.ending,
      exitCode: run.exitCode,
      startedAt: run.startedAt,
      endedAt: run.endedAt,
    })),
  };
}

export function toRefreshStepOutputCommand(
  input: RefreshOutputInput,
): RefreshStepOutputCommand {
  return new RefreshStepOutputCommand({
    runId: input.runId,
    seq: input.seq,
    key: input.key,
  });
}

function toOutputState(state: OutputStateDto): OutputState {
  return {
    label: state.label,
    state: state.state,
    tone: state.tone,
    checks:
      state.checks === null
        ? null
        : {
            passed: state.checks.passed,
            running: state.checks.running,
            failed: state.checks.failed,
          },
    rows: state.rows.map((row) => ({
      label: row.label,
      value: row.value,
      tone: row.tone,
    })),
  };
}

function toStateAnswer(answer: StateAnswerDto): OutputRefreshAnswer {
  return { kind: "state", state: toOutputState(answer.state), at: answer.at };
}

function toFailedAnswer(answer: FailedAnswerDto): OutputRefreshAnswer {
  return {
    kind: "failed",
    reason: answer.reason,
    last: answer.last === null ? null : toOutputState(answer.last),
    lastAt: answer.lastAt,
  };
}

export function toOutputRefreshed(
  answer: RefreshStepOutputResponseDto | null,
): OutputRefreshed {
  return {
    answer:
      answer === null
        ? null
        : answer.kind === "state"
          ? toStateAnswer(answer)
          : toFailedAnswer(answer),
  };
}

export function toTestStepCommand(input: TestStepInput): TestStepCommand {
  return new TestStepCommand({
    flowId: input.flowId,
    stepId: input.stepId,
    inputs: input.inputs,
    orgId: input.orgId,
  });
}

export function toGetStepTestQuery(input: StepTestTarget): GetStepTestQuery {
  return new GetStepTestQuery({ flowId: input.flowId, stepId: input.stepId });
}

export function toStepTest(test: TestStepResponseDto): StepTest {
  return {
    flowId: test.flowId,
    stepId: test.stepId,
    script: test.script,
    status: test.status,
    failure: test.failure,
    inputs: test.inputs.map(({ name, value, secret }) => ({
      name,
      value,
      secret,
    })),
    argument: test.argument,
    from: test.from,
    secrets: test.secrets,
    startedAt: test.startedAt,
    durationMs: test.durationMs,
    exitCode: test.exitCode,
    signal: test.signal,
    log: {
      lines: test.log.lines.map(({ n, stream, text }) => ({ n, stream, text })),
      dropped: test.log.dropped,
    },
    outputs: test.outputs.map(({ key, value }) => ({ key, value })),
  };
}

export function toStepTestRead(
  test: GetStepTestResponseDto | null,
): StepTestRead {
  return { test: test === null ? null : toStepTest(test) };
}
