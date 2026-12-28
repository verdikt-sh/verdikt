import { Injectable } from "@nestjs/common";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  AnsweredMutation,
  RefusalNotice,
  PendingNotice,
  WatchRefusalNoticesOptions,
} from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.types";
import { TaskService } from "@repo/core/modules/task/task.service";
import { SYNC_REFUSAL_CODES } from "@repo/server-contract/errors";

const ROWS_NAMED_BY_THEIR_TASK: ReadonlySet<string> = new Set([
  "task.save",
  "task.label",
  "taskActivity.save",
]);

function textOf(args: AnsweredMutation["args"], field: string): string | null {
  const value = args[field];
  return typeof value === "string" ? value : null;
}

function isOwnedElsewhere({ name, outcome, code }: AnsweredMutation): boolean {
  return (
    outcome === "refused" &&
    code === SYNC_REFUSAL_CODES.NOT_OWNER &&
    name !== "commentThread.resolve"
  );
}

function merged(
  pending: PendingNotice | null,
  next: PendingNotice,
): PendingNotice {
  if (pending === null) {
    return next;
  }
  const taskId = pending.taskId === next.taskId ? next.taskId : null;
  return {
    taskId,
    notice: {
      ...next.notice,
      title:
        taskId === null ? null : (next.notice.title ?? pending.notice.title),
      refusals: pending.notice.refusals + next.notice.refusals,
    },
  };
}

@Injectable()
export class SyncRefusalService {
  private readonly logger: LoggerPort;
  private readonly refused = new Map<string, AnsweredMutation[]>();
  private readonly pending = new Map<string, PendingNotice>();
  private wake = Promise.withResolvers<void>();

  public constructor(
    private readonly tasks: TaskService,
    private readonly comments: CommentService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public answered(orgId: string, mutations: readonly AnsweredMutation[]): void {
    for (const mutation of mutations) {
      if (isOwnedElsewhere(mutation)) {
        this.refused.set(orgId, [...(this.refused.get(orgId) ?? []), mutation]);
      } else if (mutation.code !== null) {
        this.logger.warn("the server refused a change", {
          mutation: mutation.id,
          code: mutation.code,
        });
      }
    }
  }

  public async runEnded(orgId: string): Promise<void> {
    const refused = this.refused.get(orgId) ?? [];
    this.refused.delete(orgId);
    if (refused.length === 0) {
      return;
    }
    const taskIds = new Set<string | null>();
    for (const mutation of refused) {
      const taskId = await this.taskOf(mutation);
      this.logger.error("the server refused a mutation as not this member's", {
        name: mutation.name,
        id: textOf(mutation.args, "id"),
        taskId,
        code: mutation.code,
      });
      taskIds.add(taskId);
    }
    const taskId = taskIds.size === 1 ? ([...taskIds][0] ?? null) : null;
    const title = taskId === null ? null : await this.titleOf(taskId);
    this.hold({ taskId, notice: { orgId, title, refusals: refused.length } });
  }

  public async *watch({
    signal,
  }: WatchRefusalNoticesOptions): AsyncGenerator<RefusalNotice> {
    const left = leftOf(signal);
    for (;;) {
      if (signal?.aborted === true) {
        return;
      }
      const woken = this.wake.promise;
      const notices = [...this.pending.values()].map(({ notice }) => notice);
      this.pending.clear();
      yield* notices;
      await Promise.race([woken, left]);
    }
  }

  private hold(next: PendingNotice): void {
    const { orgId } = next.notice;
    this.pending.set(orgId, merged(this.pending.get(orgId) ?? null, next));
    const woken = this.wake;
    this.wake = Promise.withResolvers<void>();
    woken.resolve();
  }

  private async taskOf({
    name,
    args,
  }: AnsweredMutation): Promise<string | null> {
    if (ROWS_NAMED_BY_THEIR_TASK.has(name)) {
      return textOf(args, "id");
    }
    if (name !== "comment.save") {
      return textOf(args, "taskId");
    }
    const threadId = textOf(args, "threadId");
    if (threadId === null) {
      return null;
    }
    try {
      return await this.comments.taskOfThread(threadId);
    } catch (error) {
      this.logger.warn("the task of a refused comment could not be read", {
        err: error,
      });
      return null;
    }
  }

  private async titleOf(taskId: string): Promise<string | null> {
    try {
      return await this.tasks.titleOf(taskId);
    } catch (error) {
      this.logger.warn("the title of a refused task could not be read", {
        taskId,
        err: error,
      });
      return null;
    }
  }
}
