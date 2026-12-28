import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { CommentNames } from "@repo/host/command/comment-names";

export class CommentUnreadRunner implements CommandRunner<"comment mark-unread"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"comment mark-unread">): Promise<CommandPlan> {
    const [{ thread, comment }, me] = await Promise.all([
      new CommentNames(at).comment(words.comment),
      at.host.comment.author(),
    ]);
    if (comment.author.id === me.id) {
      throw new CommandRefusal({
        code: "COMMAND.OWN_COMMENT",
        message: "A comment you wrote is always read.",
        help: "verdikt comment list",
      });
    }
    return {
      kind: "do",
      calls: [
        planned("comment.markUnread", {
          input: { threadId: thread.id, commentId: comment.id },
          about: { title: comment.body, id: thread.id },
        }),
      ],
    };
  }
}
