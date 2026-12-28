import { Injectable } from "@nestjs/common";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import type { AgentTokenSource } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  AgentProviderService,
  TOKEN_SOURCE_LINES_AT_ONCE,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { ConversationHold } from "@repo/core/modules/cost/domain/conversation-hold/conversation-hold.types";
import { ConversationFileService } from "@repo/core/modules/cost/services/conversation-file/conversation-file.service";
import type {
  AskedConversation,
  ConversationReading,
  CostConversation,
  EndedReading,
  LeftConversation,
} from "@repo/core/modules/cost/services/conversation-reading/conversation-reading.types";
import { CostGapService } from "@repo/core/modules/cost/services/cost-gap/cost-gap.service";
import { CostQueueService } from "@repo/core/modules/cost/services/cost-queue/cost-queue.service";
import {
  CostRecordService,
  type ReadPosition,
} from "@repo/core/modules/cost/services/cost-record/cost-record.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type SessionConversationPlace,
  SessionService,
} from "@repo/core/modules/session/session.service";

interface Batch {
  waiting: ConversationReading[];
  refused: Set<CostConversation>;
}

function repliesIn({ waiting }: Batch): number {
  return waiting.reduce((sum, { reading }) => sum + reading.replies.length, 0);
}

function isStillIn(
  { conversationId, conversationFile }: SessionConversationPlace,
  left: LeftConversation,
): boolean {
  return conversationFile !== null && conversationId === left.conversationId;
}

function eachOnce(
  places: readonly SessionConversationPlace[],
): SessionConversationPlace[] {
  return [
    ...new Map(
      places.map((place) => [
        `${place.sessionId}:${place.conversationId}`,
        place,
      ]),
    ).values(),
  ];
}

function eachFileOf(
  places: readonly SessionConversationPlace[],
  holds: readonly ConversationHold[],
): CostConversation[] {
  const sessions = eachOnce(places);
  const files = new Set(
    places.flatMap(({ conversationFile }) => conversationFile ?? []),
  );
  const [first = null] = files;
  return sessions.slice(0, 1).flatMap(({ conversationId, agent }) =>
    (files.size === 0 ? [null] : [...files]).map((conversationFile) => ({
      conversationId,
      conversationFile,
      agent,
      sessions,
      holds,
      holders: sessions.filter(
        (session) => (session.conversationFile ?? first) === conversationFile,
      ),
    })),
  );
}

@Injectable()
export class ConversationReadingService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly agents: AgentProviderService,
    private readonly sessions: SessionService,
    private readonly files: ConversationFileService,
    private readonly records: CostRecordService,
    private readonly gaps: CostGapService,
    private readonly queue: CostQueueService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "token-reading" });
  }

  public async tasksOf(asked: readonly AskedConversation[]): Promise<string[]> {
    return (await this.sharing(asked)).map(({ taskId }) => taskId);
  }

  public async read(
    asked: readonly AskedConversation[],
    { isLast }: { isLast: boolean },
  ): Promise<void> {
    const begunAt = this.clock.now();
    const conversations = await this.conversationsOf(asked);
    const positions = await this.records.positionsOf(
      conversations.flatMap(({ conversationFile }) => conversationFile ?? []),
    );
    const batch: Batch = { waiting: [], refused: new Set() };
    const ended: EndedReading[] = [];
    for (const conversation of conversations) {
      const source = this.agents.costOf(conversation.agent)?.tokens ?? null;
      if (source === null) {
        continue;
      }
      const position =
        positions.get(conversation.conversationFile ?? "") ?? null;
      const end = await this.readOne(conversation, { source, position, batch });
      if (this.queue.isClosed()) {
        break;
      }
      ended.push(end);
    }
    await this.write(batch);
    if (isLast) {
      await this.gaps.settle(
        ended.map((end) =>
          batch.refused.has(end.conversation)
            ? { ...end, untold: "read-failed" }
            : end,
        ),
        { begunAt },
      );
    }
  }

  private async readOne(
    conversation: CostConversation,
    {
      source,
      position,
      batch,
    }: {
      source: AgentTokenSource;
      position: ReadPosition | null;
      batch: Batch;
    },
  ): Promise<EndedReading> {
    const { conversationFile, agent } = conversation;
    const readAt = position?.settledAt ?? null;
    const nothingTold = {
      conversation,
      unread: null,
      readAt,
      lastToldAt: null,
    };
    if (conversationFile === null) {
      return { ...nothingTold, untold: "agent-reports-nothing" };
    }
    let cursor = position?.cursor ?? null;
    try {
      for await (const reading of source.readings(conversationFile, cursor)) {
        const { missing: untold, unread, lastToldAt } = reading;
        if (reading.cursor !== cursor) {
          batch.waiting.push({ conversation, reading });
          ({ cursor } = reading);
        }
        if (reading.more || repliesIn(batch) >= TOKEN_SOURCE_LINES_AT_ONCE) {
          await this.write(batch);
        }
        if (!reading.more) {
          return { conversation, untold, unread, readAt, lastToldAt };
        }
        if (batch.refused.has(conversation) || this.queue.isClosed()) {
          break;
        }
      }
    } catch (error) {
      this.logger.warn("a conversation could not be read for its costs", {
        sessionIds: conversation.sessions.map(({ sessionId }) => sessionId),
        agent,
        err: error,
      });
    }
    return { ...nothingTold, untold: "read-failed" };
  }

  private async write(batch: Batch): Promise<void> {
    const readings = batch.waiting.splice(0);
    if (readings.length > 0) {
      await this.record(readings, batch.refused);
      await eventLoopTurn();
    }
  }

  private async record(
    readings: readonly ConversationReading[],
    refused: Set<CostConversation>,
  ): Promise<void> {
    try {
      await this.records.record(readings);
    } catch (error) {
      const [reading] = readings;
      if (readings.length === 1 && reading !== undefined) {
        const { sessions } = reading.conversation;
        refused.add(reading.conversation);
        this.logger.error("the costs of a conversation were not written", {
          sessionIds: sessions.map(({ sessionId }) => sessionId),
          err: error,
        });
        return;
      }
      for (const each of readings) {
        await this.record([each], refused);
      }
    }
  }

  private async conversationsOf(
    asked: readonly AskedConversation[],
  ): Promise<CostConversation[]> {
    const places = await this.files.located(await this.sharing(asked));
    const holds = Map.groupBy(
      await this.sessions.conversationHistory().holdsOf(eachOnce(places)),
      ({ conversationId }) => conversationId,
    );
    return [
      ...Map.groupBy(places, ({ conversationId }) => conversationId),
    ].flatMap(([conversationId, sharing]) =>
      eachFileOf(sharing, holds.get(conversationId) ?? []),
    );
  }

  private async sharing(
    asked: readonly AskedConversation[],
  ): Promise<SessionConversationPlace[]> {
    const found = new Map(
      (
        await this.sessions.conversationHistory().placesOf({
          sessionIds: asked.map(({ sessionId }) => sessionId),
        })
      ).map((place) => [place.sessionId, place]),
    );
    const places = asked.flatMap(({ sessionId, left }) => {
      const place = found.get(sessionId) ?? null;
      if (place === null) {
        return [];
      }
      return [
        left === null || isStillIn(place, left) ? place : { ...place, ...left },
      ];
    });
    const sharing = await this.sessions.conversationHistory().placesOf({
      conversationIds: places.map(({ conversationId }) => conversationId),
    });
    return [...places, ...sharing];
  }
}
