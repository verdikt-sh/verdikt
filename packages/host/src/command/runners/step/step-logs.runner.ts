import { wholeNumber } from "@repo/host/command/amounts";
import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { RunNames } from "@repo/host/command/run-names";
import { changedScript } from "@repo/host/command/run-reading";
import { logText, type ScriptLog } from "@repo/host/command/script-log";
import type { StepScriptRun } from "@repo/sdk";

const NO_SCRIPT = "This step ran no script yet.";

function endOf({
  status,
  ending,
  exitCode,
  missingCommand,
  script,
}: StepScriptRun): string | null {
  if (status === "running") {
    return null;
  }
  if (ending === "changed") {
    return changedScript(script);
  }
  const how =
    ending === null || ending === "code"
      ? `exit ${String(exitCode ?? 0)}`
      : ending;
  return `Ended: ${status}, ${how}${missingCommand === null ? "" : `, no command ${missingCommand}`}.`;
}

function outputOf(run: StepScriptRun, log: ScriptLog): CommandOutput {
  return { data: run, text: logText(log, endOf(run)), verbatim: true };
}

async function* followed(
  changes: AsyncIterable<StepScriptRun>,
): AsyncGenerator<CommandOutput> {
  let isFirst = true;
  for await (const run of changes) {
    const { lines, dropped } = run.log;
    if (lines.length > 0 || run.status !== "running") {
      yield outputOf(run, { lines, dropped: isFirst ? dropped : 0 });
    }
    isFirst = false;
    if (run.status !== "running") {
      return;
    }
  }
}

function attemptOf(given: string | null): number | null {
  if (given === null) {
    return null;
  }
  const attempt = wholeNumber(given);
  if (attempt === null) {
    throw mistyped("--attempt takes a number.", "verdikt help step logs");
  }
  return attempt;
}

export class StepLogsRunner implements CommandRunner<"step logs"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"step logs">): Promise<CommandPlan> {
    const { runId, seq } = await new RunNames(at).step(words.step, {
      shared,
      round: options.round,
    });
    const input = { runId, seq, attempt: attemptOf(options.attempt) };
    const read = await at.host.script.step(input);
    if (read === null) {
      return show(null, NO_SCRIPT);
    }
    if (!shared.watch) {
      return { kind: "show", output: outputOf(read, read.log) };
    }
    const changes = await at.host.script.watchStep(
      { ...input, after: 0 },
      { signal: at.signal },
    );
    return { kind: "watch", pieces: followed(changes) };
  }
}
