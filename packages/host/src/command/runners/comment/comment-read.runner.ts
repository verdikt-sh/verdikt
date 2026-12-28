import {
  type CommandPlan,
  type CommandRunner,
  type PlannedCall,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { CommentNames, openingOf } from "@repo/host/command/comment-names";

const HELP = "verdikt help comment mark-read";

export class CommentReadRunner implements CommandRunner<"comment mark-read"> {
  public async plan(
    input: RunnerInput<"comment mark-read">,
  ): Promise<CommandPlan> {
    const { words, options } = input;
    if (options.all === words.thread.length > 0) {
      throw mistyped("Name comment threads, or say --all, not both.", HELP);
    }
    if (options.all) {
      return { kind: "do", calls: [await this.wholeTask(input)] };
    }
    if (options.document !== null) {
      throw mistyped("--document goes with --all.", HELP);
    }
    const names = new CommentNames(input.at);
    const threads = await Promise.all(
      words.thread.map((word) => names.thread(word)),
    );
    return {
      kind: "do",
      calls: threads.flatMap((thread) => {
        const last = thread.comments.at(-1);
        return last === undefined
          ? []
          : [
              planned("comment.markRead", {
                input: { threadId: thread.id, upTo: last.id },
                about: { title: openingOf(thread), id: last.id },
              }),
            ];
      }),
    };
  }

  private async wholeTask({
    options,
    shared,
    at,
  }: RunnerInput<"comment mark-read">): Promise<PlannedCall> {
    const names = new CommentNames(at);
    const task = await names.task(shared.task);
    const document =
      options.document === null
        ? null
        : await names.document(task, options.document);
    return planned("comment.markAllRead", {
      input: { taskId: task.id, path: document?.path ?? null },
      about: {
        title:
          document === null
            ? `Every comment of ${task.title}`
            : `Every comment of ${document.name}`,
      },
    });
  }
}
