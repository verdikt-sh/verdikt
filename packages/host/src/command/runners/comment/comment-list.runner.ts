import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { age, cut, oneLine } from "@repo/host/command/command-text";
import {
  type CommentedDocument,
  CommentNames,
} from "@repo/host/command/comment-names";
import { threadsOfTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";
import { Passage } from "@repo/host/command/passage";
import type { Comment, CommentThread, UnreadCommentThread } from "@repo/sdk";
import { authorLine } from "@repo/sdk/author-line";

const QUOTE_SHOWN = 80;

interface CountedThread extends CommentThread {
  readonly unread: number;
}

interface ListedThread extends CountedThread {
  readonly line: number | null;
  readonly outdated: boolean;
}

function commentLine(comment: Comment, now: Date): string {
  const { id, author, writtenWith, createdAt, body, deleted } = comment;
  const words = deleted ? ["(deleted)"] : body.trimEnd().split(/\r?\n/u);
  return [
    `    ${shortIdOf(id)}  ${oneLine(authorLine({ author, writtenWith }))}  ${age(new Date(createdAt), now)}`,
    ...words.map((line) => `      ${line}`.trimEnd()),
  ].join("\n");
}

function threadText(thread: ListedThread, now: Date): string {
  const name = thread.path.split("/").at(-1) ?? thread.path;
  const state = [
    thread.resolvedAt === null ? "open" : "resolved",
    ...(thread.outdated ? ["outdated"] : []),
    ...(thread.unread > 0 ? [`${String(thread.unread)} unread`] : []),
  ].join(", ");
  return [
    `${shortIdOf(thread.id)}  ${name}${thread.line === null ? "" : `:${String(thread.line)}`}  ${state}`,
    `  on "${cut(thread.anchor.exact, QUOTE_SHOWN)}"`,
    ...thread.comments.map((comment) => commentLine(comment, now)),
  ].join("\n");
}

function shown(threads: readonly ListedThread[], none: string): CommandPlan {
  return show(
    { threads },
    threads.length === 0
      ? none
      : threads.map((thread) => threadText(thread, new Date())).join("\n\n"),
  );
}

export class CommentListRunner implements CommandRunner<"comment list"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"comment list">): Promise<CommandPlan> {
    const { threads: unread } = await at.host.comment.listUnread();
    if (options.unread && words.document === null && shared.task === null) {
      return this.unreadEverywhere(at, unread);
    }
    const names = new CommentNames(at);
    const task = await names.task(shared.task);
    const document: CommentedDocument | null =
      words.document === null
        ? null
        : await names.document(task, words.document);
    const { threads } = await at.host.comment.listThreads({
      taskId: task.id,
      path: document?.path ?? null,
    });
    const listed = this.withUnread(threads, unread).filter(
      (thread) =>
        (options.resolved || thread.resolvedAt === null) &&
        (!options.unread || thread.unread > 0),
    );
    const hidden = threads.length - listed.length;
    return shown(
      await this.placed(names, listed),
      options.unread || hidden === 0
        ? "No comment."
        : `No open comment. ${String(hidden)} resolved: add --resolved.`,
    );
  }

  private async unreadEverywhere(
    at: RunnerInput<"comment list">["at"],
    unread: readonly UnreadCommentThread[],
  ): Promise<CommandPlan> {
    const taskIds = [...new Set(unread.map(({ taskId }) => taskId))];
    const threads = await threadsOfTasks(at.host, taskIds);
    return shown(
      await this.placed(
        new CommentNames(at),
        this.withUnread(threads, unread).filter((thread) => thread.unread > 0),
      ),
      "Every comment is read.",
    );
  }

  private async placed(
    names: CommentNames,
    threads: readonly CountedThread[],
  ): Promise<ListedThread[]> {
    const passages = new Map<string, Promise<Passage | null>>();
    return Promise.all(
      threads.map(async (thread) => {
        const key = `${thread.taskId} ${thread.path}`;
        const reading = passages.get(key) ?? this.passageOf(names, thread);
        passages.set(key, reading);
        const line = (await reading)?.lineOf(thread.anchor) ?? null;
        return { ...thread, line, outdated: line === null };
      }),
    );
  }

  private async passageOf(
    names: CommentNames,
    { taskId, path }: CommentThread,
  ): Promise<Passage | null> {
    try {
      const document = await names.document(await names.task(taskId), path);
      return new Passage(await names.content(document));
    } catch (error) {
      if (error instanceof CommandRefusal) {
        return null;
      }
      throw error;
    }
  }

  private withUnread(
    threads: readonly CommentThread[],
    unread: readonly UnreadCommentThread[],
  ): CountedThread[] {
    const counts = new Map(unread.map((one) => [one.threadId, one.unread]));
    return threads.map((thread) => ({
      ...thread,
      unread: counts.get(thread.id) ?? 0,
    }));
  }
}
