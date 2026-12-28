import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { shortIdOf } from "@repo/host/command/object-names";
import { codeNotKept } from "@repo/host/command/run-code";
import { foregroundNote } from "@repo/host/command/run-code-return";
import {
  playedRunWords,
  restartOf,
  RunNames,
} from "@repo/host/command/run-names";
import type { PlayedRun } from "@repo/sdk/checkpoint";

async function runThere(
  { host }: RunnerPlace,
  taskId: string,
): Promise<PlayedRun | null> {
  const codes = await host.checkpoint.runCodes({ taskId });
  return codes?.runs.find(({ source }) => source === "worktree") ?? null;
}

export class RunWorkFromRunner implements CommandRunner<"run work-from"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"run work-from">): Promise<CommandPlan> {
    const run = await new RunNames(at).played(words.run, {
      beforeRestart: restartOf(options["before-restart"], "before-restart"),
      shared,
    });
    const { taskId, runId, beforeRestart, said } = run;
    const input = { taskId, runId, beforeRestart };
    const there = await runThere(at, taskId);
    if (there?.runId === runId && there.beforeRestart === beforeRestart) {
      return show(
        { taskId, branch: null },
        `The worktree already has the code of ${said}. Nothing was done.`,
      );
    }
    const [view, running] = await Promise.all([
      at.host.checkpoint.workFromView(input),
      foregroundNote(at, taskId),
    ]);
    if (view === null) {
      throw codeNotKept(said, taskId);
    }
    if (view.blocked !== null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: `The worktree could not go back to ${said}. ${view.blocked}`,
        help: `verdikt task show ${shortIdOf(taskId)}`,
      });
    }
    const branch = view.created
      ? `on a new branch, ${view.branch}, since its own got other commits or is in use elsewhere`
      : `on ${view.branch}`;
    const notes = [
      ...(there === null
        ? []
        : [
            "What is in the worktree is kept as it is now, your own changes included.",
          ]),
      ...running,
    ];
    return {
      kind: "do",
      preview: [
        `Would give the worktree the code of ${said}, ${branch}.`,
        ...notes,
        "Nothing was done.",
      ].join("\n"),
      calls: [
        planned("checkpoint.workFrom", {
          input,
          about: {
            title: said,
            detail: `Branch: ${view.branch}`,
          },
        }),
      ],
      after: (answers) => {
        const [moved] = answers.flatMap((answer) =>
          isAnswerOf("checkpoint.workFrom", answer) ? [answer.output] : [],
        );
        const branchNow = moved?.branch ?? null;
        if (branchNow === null) {
          throw new CommandRefusal({
            code: "COMMAND.NOT_POSSIBLE_NOW",
            message: `The worktree could not go back to ${said}.`,
            help: `verdikt run code --task ${shortIdOf(taskId)}`,
          });
        }
        return Promise.resolve({
          data: { taskId, runId, beforeRestart, branch: branchNow, there },
          text: [
            `The worktree has the code of ${said}, on ${branchNow}.`,
            ...running,
            ...(there === null
              ? []
              : [`Undo: verdikt run work-from ${playedRunWords(there)}`]),
          ].join("\n"),
        });
      },
    };
  }
}
