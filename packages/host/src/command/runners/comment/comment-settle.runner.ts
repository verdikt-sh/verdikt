import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommentNames, openingOf } from "@repo/host/command/comment-names";

interface SettleInput {
  readonly words: { readonly thread: readonly string[] };
  readonly at: RunnerPlace;
}

export class CommentSettleRunner
  implements CommandRunner<"comment resolve">, CommandRunner<"comment reopen">
{
  public constructor(
    private readonly path: "comment.resolve" | "comment.reopen",
  ) {}

  public async plan({ words, at }: SettleInput): Promise<CommandPlan> {
    const names = new CommentNames(at);
    const found = await Promise.all(
      words.thread.map((word) => names.thread(word)),
    );
    const once = new Map(found.map((thread) => [thread.id, thread]));
    return {
      kind: "do",
      calls: [...once.values()].map((thread) =>
        planned(this.path, {
          input: { threadId: thread.id },
          about: { title: openingOf(thread), id: thread.id },
        }),
      ),
    };
  }
}
