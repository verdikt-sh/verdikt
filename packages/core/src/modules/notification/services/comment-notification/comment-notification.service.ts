import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { CommentArrival } from "@repo/core/modules/comment/comment.service";
import { CommentsPulledEvent } from "@repo/core/modules/comment/domain/comment-thread/comments-pulled.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  NOTIFIED_COMMENT_CURSOR_REPOSITORY,
  type NotifiedCommentCursorRepositoryPort,
} from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository.port";
import { NotifiedCommentCursorAggregate } from "@repo/core/modules/notification/domain/notified-comment-cursor/notified-comment-cursor.aggregate";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { authorLine } from "@repo/sdk/author-line";

const UNNAMED_AUTHOR = "Someone";

function concernsMe(arrival: CommentArrival): boolean {
  return arrival.documentMine || arrival.iWroteInThread;
}

@EventsHandler(CommentsPulledEvent)
@Injectable()
export class CommentNotificationService implements IEventHandler<CommentsPulledEvent> {
  private readonly logger: LoggerPort;
  private queue: Promise<void> = Promise.resolve();

  public constructor(
    @Inject(NOTIFIED_COMMENT_CURSOR_REPOSITORY)
    private readonly cursors: NotifiedCommentCursorRepositoryPort,
    private readonly preferences: PreferenceService,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
    private readonly team: TeamService,
    private readonly texts: NotificationTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public handle(event: CommentsPulledEvent): Promise<void> {
    this.queue = this.queue.then(() => this.pulledOrLogged(event));
    return this.queue;
  }

  private async pulledOrLogged(event: CommentsPulledEvent): Promise<void> {
    try {
      await this.pulled(event);
    } catch (error) {
      this.logger.error("the comments of a pull could not be notified", {
        orgId: event.orgId,
        err: error,
      });
    }
  }

  private async pulled({
    orgId,
    page: { reached, cursor: pulledTo, arrivals },
  }: CommentsPulledEvent): Promise<void> {
    const at = this.clock.now();
    const mine = arrivals.filter(concernsMe);
    const commentIds = mine.map(({ commentId }) => commentId);
    const cursor = await this.cursors.getKnowing({ orgId, commentIds });
    if (cursor === null) {
      const started = NotifiedCommentCursorAggregate.start({
        orgId,
        seq: Math.max(reached, ...arrivals.map(({ seq }) => seq)),
        at,
      });
      started.remember(commentIds);
      await this.cursors.save(started);
      return;
    }
    const fresh = mine.filter((arrival) => cursor.isNews(arrival));
    cursor.advance(pulledTo, at);
    cursor.remember(commentIds);
    await this.cursors.save(cursor);
    if (fresh.length === 0 || !(await this.preferences.get("notifyComments"))) {
      return;
    }
    const [names, sound] = await Promise.all([
      this.server.memberNames(orgId),
      this.delivery.sound(),
    ]);
    for (const arrival of fresh.toSorted((one, other) => one.seq - other.seq)) {
      const task = arrival.memberTask
        ? await this.team.titleOf(arrival.taskId)
        : await this.tasks.titleOf(arrival.taskId);
      await this.delivery.deliver(
        this.texts.comment({
          ...arrival,
          orgId,
          task: task ?? "",
          author: authorLine({
            author: { name: names.get(arrival.author) ?? UNNAMED_AUTHOR },
            writtenWith: arrival.writtenWith,
          }),
          sound,
        }),
      );
    }
  }
}
