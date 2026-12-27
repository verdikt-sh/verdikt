import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal, notFound } from "@repo/host/command/command-refusal";
import { liveTasks, threadsOfTasks } from "@repo/host/command/live-tasks";
import {
  type NamedObject,
  objectNamed,
  objectNamedOrNull,
  shortIdOf,
} from "@repo/host/command/object-names";
import type { Comment, CommentThread } from "@repo/sdk";

export interface CommentedTask extends NamedObject {
  readonly memberTask: boolean;
}

export interface CommentedDocument {
  readonly task: CommentedTask;
  readonly path: string;
  readonly name: string;
}

export interface PlacedComment {
  readonly thread: CommentThread;
  readonly comment: Comment;
}

const LIST = "verdikt comment list";

export function openingOf(thread: CommentThread): string {
  return thread.comments.find(({ deleted }) => !deleted)?.body ?? "";
}

export class CommentNames {
  private everywhere: Promise<CommentThread[]> | null = null;
  private ownThreads: Promise<CommentThread[]> | null = null;

  public constructor(
    private readonly at: Pick<RunnerPlace, "host" | "names" | "own">,
  ) {}

  public async task(word: string | null): Promise<CommentedTask> {
    const { host, names } = this.at;
    if (word === null) {
      return { ...(await names.own("task")), memberTask: false };
    }
    try {
      return { ...(await names.find("task", word)), memberTask: false };
    } catch (error) {
      if (!(error instanceof CommandRefusal)) {
        throw error;
      }
      const { cards } = await host.team.board();
      const card = objectNamedOrNull(word, {
        kind: "task",
        list: "verdikt task board",
        objects: cards.map(({ taskId, title }) => ({ id: taskId, title })),
      });
      if (card === null) {
        throw error;
      }
      return { ...card, memberTask: true };
    }
  }

  public async document(
    task: CommentedTask,
    word: string,
  ): Promise<CommentedDocument> {
    if (!task.memberTask) {
      const { id, title } = await this.at.names.find("document", {
        word,
        scope: { taskId: task.id },
      });
      return { task, path: id, name: title };
    }
    const view = await this.at.host.team.task({ taskId: task.id });
    const { id, title } = objectNamed(word, {
      kind: "document",
      list: `verdikt task show ${task.id}`,
      objects: (view?.documents ?? []).map(({ path, title: also }) => ({
        id: path,
        title: path,
        also: [path.split("/").at(-1) ?? path, also ?? path],
      })),
    });
    return { task, path: id, name: title };
  }

  public async content({
    task,
    path,
    name,
  }: CommentedDocument): Promise<string> {
    const { host } = this.at;
    const read = task.memberTask
      ? await host.team.readDocument({ taskId: task.id, path })
      : await host.document.read({ taskId: task.id, name });
    if (read?.content === null || read?.content === undefined) {
      throw new CommandRefusal({
        code: "COMMAND.DOCUMENT_UNREAD",
        message: `The words of "${name}" cannot be read.`,
        help: `verdikt document list --task ${shortIdOf(task.id)}`,
      });
    }
    return read.content;
  }

  public async thread(word: string): Promise<CommentThread> {
    return this.found(word, (threads) => {
      const thread = objectNamedOrNull(word, {
        kind: "comment thread",
        list: LIST,
        objects: threads.map((one) => ({
          id: one.id,
          title: openingOf(one),
          thread: one,
        })),
      });
      return thread?.thread ?? this.commentIn(threads, word)?.thread ?? null;
    });
  }

  public comment(word: string): Promise<PlacedComment> {
    return this.found(word, (threads) => this.commentIn(threads, word));
  }

  private commentIn(
    threads: readonly CommentThread[],
    word: string,
  ): PlacedComment | null {
    return objectNamedOrNull(word, {
      kind: "comment",
      list: LIST,
      objects: threads.flatMap((thread) =>
        thread.comments
          .filter(({ deleted }) => !deleted)
          .map((comment) => ({
            id: comment.id,
            title: comment.body,
            thread,
            comment,
          })),
      ),
    });
  }

  private async found<Found>(
    word: string,
    pick: (threads: readonly CommentThread[]) => Found | null,
  ): Promise<Found> {
    const { own } = this.at;
    const mine =
      own.taskId === null ? null : pick(await this.threadsOfOwn(own.taskId));
    if (mine !== null) {
      return mine;
    }
    this.everywhere ??= this.readEverywhere();
    const everywhere = pick(await this.everywhere);
    if (everywhere === null) {
      throw notFound(`No comment is named "${word}".`, LIST);
    }
    return everywhere;
  }

  private async readEverywhere(): Promise<CommentThread[]> {
    const { host } = this.at;
    const [tasks, { cards }] = await Promise.all([
      liveTasks(host),
      host.team.board(),
    ]);
    return threadsOfTasks(host, [
      ...new Set([
        ...tasks.map(({ id }) => id),
        ...cards.map(({ taskId }) => taskId),
      ]),
    ]);
  }

  private threadsOfOwn(taskId: string): Promise<CommentThread[]> {
    this.ownThreads ??= threadsOfTasks(this.at.host, [taskId]);
    return this.ownThreads;
  }
}
