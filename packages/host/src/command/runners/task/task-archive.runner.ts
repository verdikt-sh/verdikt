import { setTimeout as pause } from "node:timers/promises";

import { doneText } from "@repo/host/command/command-output";
import {
  type CommandPlan,
  type CommandRunner,
  type PlannedCall,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { runsOfTasks } from "@repo/host/command/live-tasks";
import { type NamedObject, shortIdOf } from "@repo/host/command/object-names";
import type { TaskRun } from "@repo/sdk";

const CLEANED_WITHIN_MS = 3000;
const OVER: ReadonlySet<string> = new Set(["success", "failed", "canceled"]);

function filesSaid(total: number): string {
  return total === 1
    ? "1 uncommitted file is kept, and comes back if you restore it."
    : `${String(total)} uncommitted files are kept, and come back if you restore it.`;
}

function runSaid(
  { runId, flowName }: Pick<TaskRun, "runId" | "flowName">,
  way: "is" | "would be",
): string {
  return `The run ${quoted(flowName)} (${shortIdOf(runId)}) ${way} interrupted where it is, and comes back with the task.`;
}

export class TaskArchiveRunner implements CommandRunner<"task archive"> {
  public async plan({
    words,
    shared,
    line,
    at,
  }: RunnerInput<"task archive">): Promise<CommandPlan> {
    const named = await Promise.all(
      words.task.map((word) => at.names.find("task", word)),
    );
    const tasks = [...new Map(named.map((task) => [task.id, task])).values()];
    const calls: PlannedCall[] = tasks.map(({ id, title }) =>
      planned("task.archive", { input: { taskId: id }, about: { title, id } }),
    );
    const interrupted = await this.runsInterrupted(tasks, at);
    return shared.dryRun
      ? {
          kind: "do",
          calls,
          preview: await this.previewOf(tasks, { at, interrupted }),
        }
      : {
          kind: "do",
          calls,
          after: async () => {
            const cleaned = await Promise.all(
              tasks.map((task) => this.cleaningSaid(task, at)),
            );
            return {
              data: {
                done: tasks.map(({ id, title }) => ({ id, title })),
                interruptedRuns: interrupted.map(
                  ({ taskId, runId, flowName }) => ({
                    taskId,
                    runId,
                    flowName,
                  }),
                ),
              },
              text: [
                doneText(line.entry, calls),
                ...interrupted.map((run) => runSaid(run, "is")),
                ...cleaned.filter((said) => said !== null),
              ].join("\n"),
            };
          },
        };
  }

  private async runsInterrupted(
    tasks: readonly NamedObject[],
    at: RunnerPlace,
  ): Promise<TaskRun[]> {
    const runs = await runsOfTasks(
      at.host,
      tasks.map(({ id }) => id),
    );
    return runs.filter(({ status }) => !OVER.has(status));
  }

  private async cleaningSaid(
    { id, title }: NamedObject,
    { host, signal }: RunnerPlace,
  ): Promise<string | null> {
    const settled = await Promise.race([
      host.task.archiveSettled({ taskId: id }),
      pause(CLEANED_WITHIN_MS, null, { signal }),
    ]);
    if (settled === null) {
      return `The cleanup of ${quoted(title)} still goes on.`;
    }
    return settled.outcome === "failed"
      ? `The cleanup of ${quoted(title)} did not finish. Verdikt tries again at the next start.`
      : null;
  }

  private async previewOf(
    tasks: readonly NamedObject[],
    {
      at: { host },
      interrupted,
    }: { at: RunnerPlace; interrupted: readonly TaskRun[] },
  ): Promise<string> {
    const said = await Promise.all(
      tasks.map(async ({ id, title }) => {
        const { uncommitted, teardown } = await host.task.uncommitted({
          taskId: id,
        });
        return [
          `Would archive ${quoted(title)} (${shortIdOf(id)}).`,
          ...(uncommitted.kind === "listed" && uncommitted.total > 0
            ? [filesSaid(uncommitted.total)]
            : []),
          ...(teardown ? ["Its teardown script would run."] : []),
          ...interrupted
            .filter(({ taskId }) => taskId === id)
            .map((run) => runSaid(run, "would be")),
        ].join(" ");
      }),
    );
    return [...said, "Nothing was done."].join("\n");
  }
}
