import { Inject, Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { CommentThreadSavedEvent } from "@repo/core/modules/comment/domain/comment-thread/comment-thread-saved.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { type ExpressionBuilder, sql } from "kysely";

export interface CommentWriter {
  orgId: string;
  owner: string;
}

type ThreadRow = ExpressionBuilder<
  { comment_thread: { owner: string; resolved_by: string | null } },
  "comment_thread"
>;

function relabelled(to: CommentWriter) {
  return (eb: ThreadRow) => ({
    org_id: to.orgId,
    owner: to.owner,
    resolved_by: eb
      .case()
      .when("resolved_by", "=", eb.ref("owner"))
      .then(to.owner)
      .else(eb.ref("resolved_by"))
      .end(),
  });
}

@EventsHandler(TaskMovedToOrganisationEvent)
@Injectable()
export class CommentRelabelService implements IEventHandler<TaskMovedToOrganisationEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(COMMENT_DB) private readonly db: CommentDb,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "comment" });
  }

  public async handle({
    taskId,
    from,
    to,
  }: TaskMovedToOrganisationEvent): Promise<void> {
    try {
      this.announce(await this.moveTask({ taskId, from, to }));
    } catch (error) {
      this.logger.warn("the comments of a moved task could not follow it", {
        err: error,
      });
    }
  }

  public async leaveOrganisation(
    orgId: string,
    to: CommentWriter,
  ): Promise<void> {
    await this.db
      .deleteFrom("member_comment")
      .where("org_id", "=", orgId)
      .execute();
    await this.db
      .deleteFrom("member_comment_thread")
      .where("org_id", "=", orgId)
      .execute();
    await this.db
      .deleteFrom("comment_outbox")
      .where("org_id", "=", orgId)
      .execute();
    await this.db
      .deleteFrom("comment_resolution_outbox")
      .where("org_id", "=", orgId)
      .execute();
    await this.db
      .updateTable("comment")
      .set({ org_id: to.orgId, owner: to.owner })
      .where("org_id", "=", orgId)
      .execute();
    const threads = await this.db
      .updateTable("comment_thread")
      .set(relabelled(to))
      .where("org_id", "=", orgId)
      .returning("id")
      .execute();
    this.announce(threads.map(({ id }) => id));
  }

  private async moveTask({
    taskId,
    from,
    to,
  }: {
    taskId: string;
    from: CommentWriter;
    to: CommentWriter;
  }): Promise<string[]> {
    const threads = await this.db
      .updateTable("comment_thread")
      .set(relabelled(to))
      .where("task_id", "=", taskId)
      .where("org_id", "=", from.orgId)
      .returning("id")
      .execute();
    const threadIds = threads.map(({ id }) => id);
    if (threadIds.length === 0) {
      return [];
    }
    const comments = await this.db
      .updateTable("comment")
      .set({ org_id: to.orgId, owner: to.owner })
      .where("thread_id", "in", threadIds)
      .where("org_id", "=", from.orgId)
      .returning("id")
      .execute();
    const target = await this.db
      .selectFrom("comment_outbox_target")
      .select("org_id")
      .where("org_id", "=", to.orgId)
      .executeTakeFirst();
    if (target === undefined) {
      return threadIds;
    }
    await this.db
      .insertInto("comment_outbox")
      .values(
        [
          ...threadIds.map((id) => ({ kind: "thread" as const, row_id: id })),
          ...comments.map(({ id }) => ({
            kind: "comment" as const,
            row_id: id,
          })),
        ].map((entry) => ({ ...entry, org_id: to.orgId, revision: 1 })),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "kind", "row_id"]).doUpdateSet({
          revision: sql`comment_outbox.revision + 1`,
        }),
      )
      .execute();
    return threadIds;
  }

  private announce(threadIds: readonly string[]): void {
    this.events.publishAll(
      threadIds.map((threadId) => new CommentThreadSavedEvent(threadId)),
    );
  }
}
