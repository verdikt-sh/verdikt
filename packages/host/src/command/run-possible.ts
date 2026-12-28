import type { CardDone } from "@repo/host/command/card-runner";
import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import { currentIn, isPast } from "@repo/host/command/run-state";
import type { StepNow } from "@repo/host/command/step-reading";
import { StepReading } from "@repo/host/command/step-reading";
import type { StepWithRuns } from "@repo/sdk";

export type CardChecked = Pick<CardDone, "calls" | "line" | "at">;

function refused(message: string, help: string): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.NOT_POSSIBLE_NOW",
    message,
    help,
  });
}

function stepOf({ calls }: CardChecked, at: RunnerPlace): Promise<StepNow> {
  const input: unknown = calls[0]?.input;
  return new StepReading(at.host).read({
    runId: String(Reflect.get(Object(input), "runId")),
    seq: Number(Reflect.get(Object(input), "seq")),
    title: "",
  });
}

export async function refuseRerun(checked: CardChecked): Promise<void> {
  const now = await stepOf(checked, checked.at);
  const { run, stepRun, steps, stepId } = now;
  const id = shortIdOf(run.runId);
  const why = `The step ${quoted(stepId)} cannot run again:`;
  if (isPast(steps, stepRun.seq)) {
    const at = currentIn(steps)?.step.id ?? "";
    const [step = ""] = stepId.split("/");
    throw refused(
      `${why} the run went on to ${quoted(at)}. Restart the run from it instead.`,
      `verdikt run restart ${shellWord(step)} --run ${id}`,
    );
  }
  if (stepRun.status === "running") {
    throw refused(`${why} it still plays.`, `verdikt run show ${id} --wait`);
  }
}

export async function refuseEntered(checked: CardChecked): Promise<void> {
  const { run, stepId } = await stepOf(checked, checked.at);
  const output = String(checked.line.words.output);
  if (run.missing.includes(output)) {
    return;
  }
  throw refused(
    run.missing.length === 0
      ? `The step ${quoted(stepId)} waits for no output.`
      : `The step ${quoted(stepId)} does not wait for ${quoted(output)}. It waits for: ${run.missing.join(", ")}.`,
    `verdikt step show ${shellWord(stepId)} --run ${shortIdOf(run.runId)}`,
  );
}

export function refuseRestart(
  steps: readonly StepWithRuns[],
  { runId, step }: { runId: string; step: string },
): void {
  const id = shortIdOf(runId);
  const playing = steps.find(({ stepRuns }) =>
    stepRuns.some(({ status }) => status === "running"),
  );
  if (playing !== undefined) {
    throw refused(
      `The run could not restart: its step ${quoted(playing.id)} still plays. Stop the run first, or wait for the step to end.`,
      `verdikt run stop ${id}`,
    );
  }
  if (steps.find(({ id: one }) => one === step)?.stepRuns.length === 0) {
    throw refused(
      `The run could not restart: it never reached the step ${quoted(step)}.`,
      `verdikt run show ${id}`,
    );
  }
}
