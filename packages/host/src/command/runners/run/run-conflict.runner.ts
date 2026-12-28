import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { oneLine } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import { mergeText, type OpenMerge } from "@repo/host/command/run-merge";
import { openMergeOf, RunReading } from "@repo/host/command/run-reading";

export class RunConflictRunner implements CommandRunner<"run conflict"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"run conflict">): Promise<CommandPlan> {
    const { host, names } = at;
    const task =
      shared.task === null
        ? await names.own("task")
        : await names.find("task", shared.task);
    const left = await host.variant.leftConflict({ taskId: task.id });
    if (left === null) {
      const open = await this.playing(at, task.id);
      return show(
        { left: null, merge: open },
        open === null
          ? "No merge is in conflict in this task."
          : mergeText(open),
      );
    }
    return show(
      { left, merge: null },
      [
        left.files.length === 0
          ? "The merge is not over, no file is in conflict any more."
          : `Still in conflict:\n${left.files.map((file) => `  ${oneLine(file)}`).join("\n")}`,
        ...(left.restorable
          ? [
              `To take the merge back: verdikt run put-back-merge --task ${shortIdOf(task.id)}`,
            ]
          : []),
      ].join("\n"),
    );
  }

  private async playing(
    { host }: RunnerPlace,
    taskId: string,
  ): Promise<OpenMerge | null> {
    const { runs } = await host.flow.taskRuns({ taskIds: [taskId] });
    const reading = new RunReading(host);
    const read = await Promise.all(
      runs.map(({ runId }) => reading.begun(runId)),
    );
    return (
      read
        .flatMap((now) => (now === null ? [] : [openMergeOf(now)]))
        .find((open) => open !== null) ?? null
    );
  }
}
