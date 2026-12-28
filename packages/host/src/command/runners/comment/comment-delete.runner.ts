import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommentNames } from "@repo/host/command/comment-names";

export class CommentDeleteRunner implements CommandRunner<"comment delete"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"comment delete">): Promise<CommandPlan> {
    const names = new CommentNames(at);
    const found = await Promise.all(
      words.comment.map((word) => names.comment(word)),
    );
    const once = new Map(found.map((one) => [one.comment.id, one]));
    return {
      kind: "do",
      calls: [...once.values()].map(({ thread, comment }) =>
        planned("comment.delete", {
          input: { threadId: thread.id, commentId: comment.id },
          about: { title: comment.body, id: comment.id },
        }),
      ),
    };
  }
}
