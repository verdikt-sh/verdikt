import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommentNames, openingOf } from "@repo/host/command/comment-names";

export class CommentReplyRunner implements CommandRunner<"comment reply"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"comment reply">): Promise<CommandPlan> {
    const thread = await new CommentNames(at).thread(words.thread);
    const id = at.mint();
    return {
      kind: "do",
      calls: [
        planned("comment.reply", {
          input: {
            threadId: thread.id,
            id,
            body: words.text,
          },
          about: { title: openingOf(thread), id, detail: words.text },
        }),
      ],
    };
  }
}
