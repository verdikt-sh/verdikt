import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import type { SharedGiven } from "@repo/host/command/command-words";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  comparedWords,
  type NamedPlayedRun,
  restartOf,
  RunNames,
} from "@repo/host/command/run-names";
import type { RunCode } from "@repo/sdk/checkpoint";

export interface ComparedOptions {
  readonly "before-restart": string | null;
  readonly against: string | null;
  readonly "against-restart": string | null;
}

export interface ComparedRun {
  readonly word: string;
  readonly options: ComparedOptions;
  readonly shared: SharedGiven;
}

export interface ComparedCode {
  readonly code: RunCode;
  readonly said: string;
  readonly since: string;
  readonly words: string;
}

export function codeNotKept(what: string, taskId: string): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.CODE_NOT_KEPT",
    message: `The code of ${what} was not kept.`,
    help: `verdikt run code --task ${shortIdOf(taskId)}`,
  });
}

export async function readRunCode(
  at: RunnerPlace,
  { word, options, shared }: ComparedRun,
): Promise<{ run: NamedPlayedRun; compared: ComparedCode }> {
  const names = new RunNames(at);
  const run = await names.played(word, {
    beforeRestart: restartOf(options["before-restart"], "before-restart"),
    shared,
  });
  const against =
    options.against === null && options["against-restart"] === null
      ? null
      : await names.played(options.against ?? word, {
          beforeRestart: restartOf(
            options["against-restart"],
            "against-restart",
          ),
          shared,
        });
  const { taskId, runId, beforeRestart, said } = run;
  if (against !== null && against.taskId !== taskId) {
    throw new CommandRefusal({
      code: "COMMAND.NOT_POSSIBLE_NOW",
      message: "Only two runs of the same task can be compared.",
      help: `verdikt run code --task ${shortIdOf(taskId)}`,
    });
  }
  const code = await at.host.checkpoint.runCode({
    taskId,
    runId,
    beforeRestart,
    against:
      against === null
        ? null
        : { runId: against.runId, beforeRestart: against.beforeRestart },
  });
  if (code === null) {
    throw codeNotKept(
      against === null ? said : `${said} or ${against.said}`,
      taskId,
    );
  }
  return {
    run,
    compared: {
      code,
      said,
      since: against?.said ?? "the start of the task",
      words: comparedWords(run, against),
    },
  };
}
