import { ContinueStepCommand } from "@repo/core/modules/flow/commands/continue-step/continue-step.command";
import { PauseRunCommand } from "@repo/core/modules/flow/commands/pause-run/pause-run.command";
import { RestartRunCommand } from "@repo/core/modules/flow/commands/restart-run/restart-run.command";
import { ResumeRunCommand } from "@repo/core/modules/flow/commands/resume-run/resume-run.command";
import { SkipStepCommand } from "@repo/core/modules/flow/commands/skip-step/skip-step.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import { TrustStepCommand } from "@repo/core/modules/flow/commands/trust-step/trust-step.command";
import { PrepareStepQuery } from "@repo/core/modules/flow/queries/prepare-step/prepare-step.query";
import type {
  FlowRunInput,
  RestartRunInput,
  RunInput,
  RunStepInput,
  SkipStepInput,
  TrustStepInput,
} from "@repo/sdk";

export function toContinueStepCommand(
  input: RunStepInput,
): ContinueStepCommand {
  return new ContinueStepCommand({ runId: input.runId, seq: input.seq });
}

export function toSkipStepCommand(input: SkipStepInput): SkipStepCommand {
  return new SkipStepCommand({
    runId: input.runId,
    seq: input.seq,
    to: input.to,
  });
}

export function toRestartRunCommand(input: RestartRunInput): RestartRunCommand {
  return new RestartRunCommand({
    runId: input.runId,
    index: input.index,
    args: input.args,
  });
}

export function toPauseRunCommand(input: RunInput): PauseRunCommand {
  return new PauseRunCommand({ runId: input.runId });
}

export function toResumeRunCommand(input: RunInput): ResumeRunCommand {
  return new ResumeRunCommand({ runId: input.runId });
}

export function toStopRunCommand(input: RunInput): StopRunCommand {
  return new StopRunCommand({ runId: input.runId });
}

export function toPrepareStepQuery(input: FlowRunInput): PrepareStepQuery {
  return new PrepareStepQuery({ sessionId: input.sessionId });
}

export function toTrustStepCommand(input: TrustStepInput): TrustStepCommand {
  return new TrustStepCommand({
    sessionId: input.sessionId,
    questions: input.questions,
  });
}
