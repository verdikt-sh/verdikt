import type {
  CommandOutput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { liveTasks, runsOfTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";
import { runState } from "@repo/host/command/run-state";
import type { TaskRun } from "@repo/sdk";

export interface ListedTask {
  readonly id: string;
  readonly title: string;
}

export function stateOf({ status, stop, paused, steps }: TaskRun): string {
  return runState({
    status,
    stop,
    paused,
    isHeld: steps.some(({ merge }) => merge?.phase === "held"),
  });
}

export class RunListing {
  public constructor(
    private readonly at: Pick<RunnerPlace, "host" | "names" | "own">,
  ) {}

  public async tasks({
    word,
    all,
  }: {
    word: string | null;
    all: boolean;
  }): Promise<ListedTask[]> {
    const { host, names, own } = this.at;
    if (word !== null) {
      return [await names.find("task", word)];
    }
    if (own.taskId !== null && !all) {
      return [await names.own("task")];
    }
    return (await liveTasks(host)).map(({ id, title }) => ({ id, title }));
  }

  public async read(
    tasks: readonly ListedTask[],
    isEvery = true,
  ): Promise<CommandOutput> {
    const titles = new Map(tasks.map(({ id, title }) => [id, title]));
    const runs = await runsOfTasks(this.at.host, [...titles.keys()]);
    const runIds = runs.map(({ runId }) => runId);
    return {
      data: { runs },
      text: table(runs, {
        none: isEvery
          ? "No run yet."
          : "No run in this task.\nNext: verdikt run list --all",
        columns: [
          { head: "id", cell: ({ runId }) => shortIdOf(runId, runIds) },
          { head: "flow", cell: ({ flowName }) => flowName },
          { head: "number", cell: ({ number }) => number },
          { head: "state", cell: stateOf },
          {
            head: "at",
            cell: ({ steps, stepIndex, stepCount }) =>
              `${steps.at(-1)?.stepId ?? "-"} (${String(Math.min(stepIndex + 1, stepCount))}/${String(stepCount)})`,
          },
          { head: "task", cell: ({ taskId }) => titles.get(taskId) ?? null },
        ],
      }),
    };
  }
}
