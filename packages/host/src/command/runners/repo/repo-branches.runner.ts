import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { RepoHere } from "@repo/host/command/repo-here";

export class RepoBranchesRunner implements CommandRunner<"repo branches"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"repo branches">): Promise<CommandPlan> {
    const { id, startBranch } = await new RepoHere(at).named(
      words.repo,
      "by its name",
    );
    const read = await at.host.repo.branches({ repoId: id });
    return show(
      read,
      table(read.branches, {
        none: "No branch.",
        columns: [
          { head: "branch", cell: ({ name }) => name },
          { head: "place", cell: ({ place }) => place },
          { head: "default", cell: ({ isDefault }) => isDefault },
          {
            head: "tasks start here",
            cell: ({ ref, isDefault }) =>
              startBranch === null ? isDefault : ref === startBranch.ref,
          },
        ],
      }),
    );
  }
}
