import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  COST_ENTRY_REPOSITORY,
  type CostEntryRepositoryPort,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import { COUNTED_BACK_MS } from "@repo/core/modules/cost/domain/services/cost-counting/cost-counting.domain-service";
import { ConversationFileService } from "@repo/core/modules/cost/services/conversation-file/conversation-file.service";
import { ConversationReadingService } from "@repo/core/modules/cost/services/conversation-reading/conversation-reading.service";
import type { AskedConversation } from "@repo/core/modules/cost/services/conversation-reading/conversation-reading.types";
import { CostOwnerService } from "@repo/core/modules/cost/services/cost-owner/cost-owner.service";
import { CostQueueService } from "@repo/core/modules/cost/services/cost-queue/cost-queue.service";
import { CostRecordService } from "@repo/core/modules/cost/services/cost-record/cost-record.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type ChangedConversation,
  SessionService,
} from "@repo/core/modules/session/session.service";

const CONVERSATIONS_AT_ONCE = 50;
const ENTRIES_AT_ONCE = 500;

interface MissedConversation {
  conversationId: string;
  asked: AskedConversation;
}

@Injectable()
export class CostCatchUpService implements OnApplicationBootstrap {
  private readonly logger: LoggerPort;
  private running: Promise<void> | null = null;

  public constructor(
    @Inject(COST_DB) private readonly db: CostDb,
    @Inject(COST_ENTRY_REPOSITORY)
    private readonly costs: CostEntryRepositoryPort,
    private readonly queue: CostQueueService,
    private readonly readings: ConversationReadingService,
    private readonly records: CostRecordService,
    private readonly owners: CostOwnerService,
    private readonly sessions: SessionService,
    private readonly files: ConversationFileService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "cost" });
  }

  public onApplicationBootstrap(): void {
    void this.run();
  }

  public run(): Promise<void> {
    this.running ??= this.catchUp().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async catchUp(): Promise<void> {
    await this.tried(() => this.followStrays());
    await this.tried(() => this.priceUnpriced());
    await this.tried(() => this.readMissed());
  }

  private async tried(work: () => Promise<void>): Promise<void> {
    await eventLoopTurn();
    if (this.queue.isClosed()) {
      return;
    }
    try {
      await work();
    } catch (error) {
      if (!this.queue.isClosed()) {
        this.logger.error("the costs missed before could not be caught up", {
          err: error,
        });
      }
    }
  }

  private async followStrays(): Promise<void> {
    for (const taskId of await this.owners.strayTasks()) {
      await this.queue.run([taskId], () => this.owners.followTask(taskId));
      await eventLoopTurn();
    }
  }

  private async priceUnpriced(): Promise<void> {
    let after: string | null = "";
    while (after !== null && !this.queue.isClosed()) {
      const page = await this.costs.findUnpriced({
        after,
        limit: ENTRIES_AT_ONCE,
      });
      const ids = page.map(({ id }) => id);
      await this.queue.run(
        page.map(({ place }) => place.taskId),
        () => this.records.priceUnpriced(ids),
      );
      after = ids.at(-1) ?? null;
      await eventLoopTurn();
    }
  }

  private async readMissed(): Promise<void> {
    const missed = [
      ...Map.groupBy(
        await this.missed(),
        ({ conversationId }) => conversationId,
      ).values(),
    ];
    for (
      let start = 0;
      start < missed.length && !this.queue.isClosed();
      start += CONVERSATIONS_AT_ONCE
    ) {
      const asked = missed
        .slice(start, start + CONVERSATIONS_AT_ONCE)
        .flat()
        .map((conversation) => conversation.asked);
      await this.queue.run(
        () => this.readings.tasksOf(asked),
        () => this.readings.read(asked, { isLast: true }),
      );
      await eventLoopTurn();
    }
  }

  private async missed(): Promise<MissedConversation[]> {
    const since = new Date(this.clock.now().getTime() - COUNTED_BACK_MS);
    const place = [
      "id",
      "session_id",
      "conversation_id",
      "conversation_file",
    ] as const;
    const gaps = await this.db
      .selectFrom("cost_gap")
      .select(place)
      .where("to_at", ">=", since)
      .where("received", "=", false)
      .execute();
    const left = await this.db
      .selectFrom("cost_left_conversation")
      .select(place)
      .where("left_at", ">=", since)
      .execute();
    const known = new Map([...gaps, ...left].map((row) => [row.id, row]));
    const current = await this.unsettled(
      await this.files.known(
        await this.sessions.conversationHistory().changedSince(since),
      ),
      known,
    );
    const earlier = await this.unsettled(
      await this.sessions.conversationHistory().leftSince(since),
      known,
    );
    return [
      ...[...known.values()].map((row) => ({
        conversationId: row.conversation_id,
        asked: {
          sessionId: row.session_id,
          left: {
            conversationId: row.conversation_id,
            conversationFile: row.conversation_file,
          },
        },
      })),
      ...current.map(({ conversationId, sessionId }) => ({
        conversationId,
        asked: { sessionId, left: null },
      })),
      ...earlier.map(({ sessionId, conversationId, conversationFile }) => ({
        conversationId,
        asked: { sessionId, left: { conversationId, conversationFile } },
      })),
    ];
  }

  private async unsettled(
    conversations: readonly ChangedConversation[],
    known: ReadonlyMap<string, unknown>,
  ): Promise<ChangedConversation[]> {
    const positions = await this.records.positionsOf(
      conversations.flatMap(({ conversationFile }) => conversationFile ?? []),
    );
    return conversations.filter(
      ({ sessionId, conversationId, conversationFile, changedAt }) => {
        if (known.has(`${sessionId}:${conversationId}`)) {
          return false;
        }
        const settledAt =
          positions.get(conversationFile ?? "")?.settledAt ?? null;
        return settledAt === null || settledAt <= changedAt;
      },
    );
  }
}
