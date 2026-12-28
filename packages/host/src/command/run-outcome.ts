import { type CardDone, runIdIn } from "@repo/host/command/card-runner";
import { doneText } from "@repo/host/command/command-output";
import {
  type CommandOutput,
  isAnswerOf,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { oneLine, quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import { RunFollowing } from "@repo/host/command/run-following";
import {
  needOf,
  type RunNow,
  RunReading,
} from "@repo/host/command/run-reading";

const OVER: ReadonlySet<string> = new Set(["success", "canceled", "failed"]);
const TAKEN: ReadonlySet<unknown> = new Set(["chosen", "put-back"]);

function fieldOf(output: object, name: string): unknown {
  const value: unknown = Reflect.get(output, name);
  return value;
}

function wasIgnored(output: unknown): boolean {
  if (typeof output !== "object" || output === null) {
    return false;
  }
  const outcome = fieldOf(output, "outcome");
  return (
    fieldOf(output, "handled") === false ||
    fieldOf(output, "target") === null ||
    (outcome !== undefined && !TAKEN.has(outcome))
  );
}

async function notMoved(
  message: string,
  { runId, at }: { runId: string | null; at: RunnerPlace },
): Promise<CommandRefusal> {
  const now =
    runId === null ? null : await new RunReading(at.host).begun(runId);
  const need = now === null ? null : needOf(now);
  return new CommandRefusal({
    code: "COMMAND.NOT_POSSIBLE_NOW",
    message: `${message} ${now === null ? "It has not begun." : (need?.text ?? standing(now))}`,
    help:
      need?.command ??
      (runId === null
        ? "verdikt run show"
        : `verdikt run show ${shortIdOf(runId)}`),
  });
}

function standing({ run: { status }, stepId }: RunNow): string {
  return OVER.has(status)
    ? `This run is already over (${status}).`
    : `Its step ${quoted(stepId)} still plays.`;
}

export function movedOr(
  message: string,
): (done: CardDone) => Promise<CommandOutput | null> {
  return async ({ answers, calls, at, waits }) => {
    const runId = runIdIn(calls[0]?.input);
    if (answers.some(({ output }) => wasIgnored(output))) {
      throw await notMoved(message, { runId, at });
    }
    return waits && runId !== null ? new RunFollowing(at).settled(runId) : null;
  };
}

function taskIdIn(calls: CardDone["calls"]): string {
  const taskId: unknown = Reflect.get(Object(calls[0]?.input), "taskId");
  return typeof taskId === "string" ? taskId : "";
}

export function mergeTakenBack({
  answers,
  calls,
  line,
}: CardDone): Promise<CommandOutput | null> {
  const [taken] = answers.flatMap((answer) =>
    isAnswerOf("variant.putBackMerge", answer) ? [answer.output] : [],
  );
  if (taken?.outcome !== "put-back") {
    throw new CommandRefusal({
      code: "COMMAND.NOT_POSSIBLE_NOW",
      message:
        taken?.outcome === "playing"
          ? "The merge still plays. Nothing was taken back."
          : "The merge could not be taken back.",
      help: `verdikt run conflict --task ${shortIdOf(taskIdIn(calls))}`,
    });
  }
  const kept =
    taken.kept === null
      ? []
      : [
          `What was changed since is kept in the commit ${taken.kept.commit}: ${taken.kept.paths.map(oneLine).join(", ")}.`,
        ];
  return Promise.resolve({
    data: taken,
    text: [doneText(line.entry, calls), ...kept].join("\n"),
  });
}
