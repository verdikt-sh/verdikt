import type {
  CommandPlan,
  CommandRunner,
  RunnerInput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { liveTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";

type RepairName = "task restore-worktree" | "task retry-worktree";

type IsBroken = (at: RunnerPlace, taskId: string) => Promise<boolean>;

export async function isWorktreeMissing(
  { host }: RunnerPlace,
  taskId: string,
): Promise<boolean> {
  return (await host.task.worktreePresence({ taskId })).kind === "missing";
}

export async function isWorktreeFailed(
  { host }: RunnerPlace,
  taskId: string,
): Promise<boolean> {
  return (
    (await liveTasks(host)).find(({ id }) => id === taskId)?.worktree.status ===
    "failed"
  );
}

export class WorktreeRepairRunner<
  Name extends RepairName,
> implements CommandRunner<Name> {
  public constructor(
    private readonly repair: CommandRunner<Name>,
    private readonly isBroken: IsBroken,
  ) {}

  public async plan(input: RunnerInput<Name>): Promise<CommandPlan> {
    const { at, line } = input;
    const word = line.words.task;
    const { id } =
      typeof word === "string" && word !== ""
        ? await at.names.find("task", word)
        : await at.names.own("task");
    if (!(await this.isBroken(at, id))) {
      throw new CommandRefusal({
        code: "COMMAND.NOTHING_TO_REPAIR",
        message: "The worktree of this task is not broken. Nothing was done.",
        help: `verdikt task show ${shortIdOf(id)}`,
      });
    }
    return this.repair.plan(input);
  }
}
