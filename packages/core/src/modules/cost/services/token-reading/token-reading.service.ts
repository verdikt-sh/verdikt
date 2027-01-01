import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  COST_ENTRY_REPOSITORY,
  type CostEntryRepositoryPort,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import { ConversationReadingService } from "@repo/core/modules/cost/services/conversation-reading/conversation-reading.service";
import { CostOwnerService } from "@repo/core/modules/cost/services/cost-owner/cost-owner.service";
import { CostQueueService } from "@repo/core/modules/cost/services/cost-queue/cost-queue.service";
import { ConversationCameBackEvent } from "@repo/core/modules/session/domain/session/conversation-came-back.event";
import { SessionConversationLeftEvent } from "@repo/core/modules/session/domain/session/session-conversation-left.event";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { SessionReplyFailedEvent } from "@repo/core/modules/session/domain/session/session-reply-failed.event";
import { SessionSubagentEndedEvent } from "@repo/core/modules/session/domain/session/session-subagent-ended.event";
import { OrganisationLeftEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-left.event";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { TaskReturnedToPersonalEvent } from "@repo/core/modules/task/domain/task/task-returned-to-personal.event";

const READ_AGAIN_MS = 1500;

type ReadingEvent =
  | ConversationCameBackEvent
  | OrganisationLeftEvent
  | SessionConversationLeftEvent
  | SessionEndedEvent
  | SessionReplyEndedEvent
  | SessionReplyFailedEvent
  | SessionSubagentEndedEvent
  | TaskMovedToOrganisationEvent
  | TaskReturnedToPersonalEvent;

type WorkedSession = Pick<SessionEndedEvent, "sessionId" | "taskId">;

@EventsHandler(
  ConversationCameBackEvent,
  OrganisationLeftEvent,
  SessionConversationLeftEvent,
  SessionEndedEvent,
  SessionReplyEndedEvent,
  SessionReplyFailedEvent,
  SessionSubagentEndedEvent,
  TaskMovedToOrganisationEvent,
  TaskReturnedToPersonalEvent,
)
@Injectable()
export class TokenReadingService
  implements IEventHandler<ReadingEvent>, BeforeApplicationShutdown
{
  private readonly waiting = new Set<string>();
  private readonly again = new Map<string, ClockTimer>();

  public constructor(
    @Inject(COST_ENTRY_REPOSITORY)
    private readonly costs: CostEntryRepositoryPort,
    private readonly queue: CostQueueService,
    private readonly readings: ConversationReadingService,
    private readonly owners: CostOwnerService,
    private readonly clock: ClockService,
  ) {}

  public handle(event: ReadingEvent): void {
    if (event instanceof SessionConversationLeftEvent) {
      this.readLeft(event);
      return;
    }
    if (this.queue.isClosed()) {
      return;
    }
    if (event instanceof OrganisationLeftEvent) {
      void this.queue.runAlone(() =>
        this.owners.leaveOrganisation(event.orgId),
      );
    } else if (
      event instanceof TaskMovedToOrganisationEvent ||
      event instanceof TaskReturnedToPersonalEvent
    ) {
      void this.queue.run([event.taskId], () =>
        this.owners.followTask(event.taskId),
      );
    } else {
      this.readSoon(event);
      this.readAgain(event);
    }
  }

  public beforeApplicationShutdown(): void {
    for (const timer of this.again.values()) {
      timer.cancel();
    }
    this.again.clear();
  }

  private readLeft({
    taskId,
    sessionId,
    conversationId,
    conversationFile,
  }: SessionConversationLeftEvent): void {
    const left = { conversationId, conversationFile };
    const asked = [{ sessionId, left }];
    const leftAt = this.clock.now();
    const noted = this.queue.runAtOnce(() =>
      this.costs.noteLeft({ taskId, sessionId, ...left, leftAt }),
    );
    void this.queue.run(
      () => this.readings.tasksOf(asked),
      async () => {
        await noted;
        await this.readings.read(asked, { isLast: true });
      },
    );
  }

  private readSoon({ sessionId }: WorkedSession): void {
    if (this.waiting.has(sessionId)) {
      return;
    }
    this.waiting.add(sessionId);
    const asked = [{ sessionId, left: null }];
    void this.queue
      .run(
        () => this.readings.tasksOf(asked),
        () => {
          this.waiting.delete(sessionId);
          return this.readings.read(asked, { isLast: false });
        },
      )
      .finally(() => {
        this.waiting.delete(sessionId);
      });
  }

  private readAgain({ sessionId }: WorkedSession): void {
    this.again.get(sessionId)?.cancel();
    const at = new Date(this.clock.now().getTime() + READ_AGAIN_MS);
    this.again.set(
      sessionId,
      this.clock.timer(at, () => {
        this.again.delete(sessionId);
        const asked = [{ sessionId, left: null }];
        void this.queue.run(
          () => this.readings.tasksOf(asked),
          () => this.readings.read(asked, { isLast: true }),
        );
      }),
    );
  }
}
