import type { CommandOutput } from "@repo/host/command/command-plan";
import { shortIdOf } from "@repo/host/command/object-names";
import type { BegunRun } from "@repo/host/command/run-following";
import { inputsLine } from "@repo/host/command/run-reading";

export interface StartedIds {
  readonly taskId: string;
  readonly sessionId: string;
  readonly runId: string | null;
}

export function withIds(output: CommandOutput, ids: StartedIds): CommandOutput {
  return { ...output, data: { ...ids, ...Object(output.data) } };
}

export function lookAt({ taskId, runId }: StartedIds): string {
  return runId === null
    ? `verdikt task show ${shortIdOf(taskId)}`
    : waitFor(runId);
}

export function withInputs(begun: BegunRun | null): string {
  return begun === null || begun.inputs.length === 0
    ? ""
    : ` with ${inputsLine(begun.inputs)}`;
}

export function waitFor(runId: string): string {
  return `verdikt run show ${shortIdOf(runId)} --wait`;
}
