import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { RepoHere } from "@repo/host/command/repo-here";

export class RepoStartFromRunner implements CommandRunner<"repo start-from"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"repo start-from">): Promise<CommandPlan> {
    const { host } = at;
    const repos = new RepoHere(at);
    const { id, name, startBranch } = await repos.named(words.repo);
    const ref =
      (await repos.branch({ id, name }, words.branch)) ?? words.branch;
    const { branches } = await host.repo.branches({ repoId: id });
    const before =
      startBranch?.name ??
      branches.find(({ isDefault }) => isDefault)?.name ??
      null;
    return {
      kind: "do",
      calls: [
        planned("repo.startFrom", {
          input: { repoId: id, ref },
          about: { title: name, id },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { repoId: id, name, ref },
          text: [
            `The tasks of ${quoted(name)} now start from ${words.branch}.`,
            ...(before === null || before === words.branch
              ? []
              : [
                  `Undo: verdikt repo start-from ${shellWord(name)} ${shellWord(before)}`,
                ]),
          ].join(" "),
        }),
    };
  }
}
