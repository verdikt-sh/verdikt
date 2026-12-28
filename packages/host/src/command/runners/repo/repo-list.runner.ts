import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";

export class RepoListRunner implements CommandRunner<"repo list"> {
  public async plan({
    at: { host },
  }: RunnerInput<"repo list">): Promise<CommandPlan> {
    const read = await host.repo.list();
    return show(
      read,
      table(read.repos, {
        none: "No repo yet. Add one: verdikt repo add <folder>",
        columns: [
          { head: "repo", cell: ({ name }) => name },
          {
            head: "tasks start from",
            cell: ({ startBranch }) => startBranch?.name ?? "default branch",
          },
          { head: "folder", cell: ({ root }) => root, whole: true },
        ],
      }),
    );
  }
}
