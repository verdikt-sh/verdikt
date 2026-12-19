import { PauseRunCommand } from "@repo/core/modules/flow/commands/pause-run/pause-run.command";
import { RestartRunCommand } from "@repo/core/modules/flow/commands/restart-run/restart-run.command";
import { ResumeRunCommand } from "@repo/core/modules/flow/commands/resume-run/resume-run.command";
import { SkipStepCommand } from "@repo/core/modules/flow/commands/skip-step/skip-step.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import type { RestartRunInput, RunInput, RunStepInput } from "@repo/sdk";

export function toSkipStepCommand(input: RunStepInput): SkipStepCommand {
  return new SkipStepCommand({ runId: input.runId, seq: input.seq });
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
