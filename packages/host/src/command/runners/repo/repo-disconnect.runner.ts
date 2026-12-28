import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { RepoHere } from "@repo/host/command/repo-here";

export class RepoDisconnectRunner implements CommandRunner<"repo disconnect"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"repo disconnect">): Promise<CommandPlan> {
    const { id, name, root } = await new RepoHere(at).named(words.repo);
    return {
      kind: "do",
      calls: [
        planned("repo.disconnect", {
          input: { repoId: id },
          about: { title: name, id },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { done: [{ id, title: name, root }] },
          text: `Disconnected ${quoted(name)}. Its folder and its tasks stay as they are. Undo: verdikt repo add ${shellWord(root)}`,
        }),
    };
  }
}
