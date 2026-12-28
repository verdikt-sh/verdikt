import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommentNames } from "@repo/host/command/comment-names";

export class CommentEditRunner implements CommandRunner<"comment edit"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"comment edit">): Promise<CommandPlan> {
    const { thread, comment } = await new CommentNames(at).comment(
      words.comment,
    );
    return {
      kind: "do",
      calls: [
        planned("comment.edit", {
          input: {
            threadId: thread.id,
            commentId: comment.id,
            body: words.text,
          },
          about: {
            title: comment.body,
            id: comment.id,
            detail: `Now: ${comment.body}\nThen: ${words.text}`,
            byHand:
              comment.writtenWith === null
                ? "You wrote this comment by hand"
                : null,
          },
        }),
      ],
    };
  }
}
