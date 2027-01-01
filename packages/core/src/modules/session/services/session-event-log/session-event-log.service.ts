import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  SESSION_EVENT_REPOSITORY,
  type SessionEventRepositoryPort,
} from "@repo/core/modules/session/database/session-event/session-event.repository.port";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import { SessionEventPayloadDomainService } from "@repo/core/modules/session/domain/services/session-event-payload/session-event-payload.domain-service";
import { SessionEventAggregate } from "@repo/core/modules/session/domain/session-event/session-event.aggregate";
import {
  PROCESS_EXIT_EVENT,
  PROCESS_EXIT_N,
  type SessionEventMoment,
} from "@repo/core/modules/session/domain/session-event/session-event.types";
import {
  type HeardConversation,
  REPLY_END_EVENT,
  REPLY_EVENTS,
  type SessionConversationPlace,
  type SessionExit,
  type SessionStatus,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  SESSION_EVENT_LOG_LIMITS,
  type SessionEventLogLimits,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.config";

const DAY_MS = 86_400_000;
const SHORTEST_DAYS = 30;
const MOMENTS = 40;
const EVERYTHING_HEARD = new Date(0);

interface HeardReply {
  conversationId: string | null;
  event: string;
  at: Date;
}

function lastOf(replies: readonly HeardReply[]): Date | null {
  return replies.length === 0
    ? null
    : new Date(Math.max(...replies.map(({ at }) => at.getTime())));
}

export interface SessionEventRecord {
  sessionId: string;
  conversationId: string | null;
  n: number;
  event: string;
  status: SessionStatus;
  body: unknown;
  bytes: number | null;
  at: Date;
}

interface SessionEnd {
  exit: SessionExit | null;
  status: SessionStatus;
  at: Date;
}

@Injectable()
export class SessionEventLogService
  implements
    OnApplicationBootstrap,
    BeforeApplicationShutdown,
    OnApplicationShutdown
{
  private readonly logger: LoggerPort;
  private buffer: SessionEventAggregate[] = [];
  private batch: readonly SessionEventAggregate[] = [];
  private timer: NodeJS.Timeout | null = null;
  private writing: Promise<void> | null = null;
  private sinceTrim = 0;
  private dropped = 0;
  private closed = false;
  private late = 0;

  public constructor(
    @Inject(SESSION_EVENT_REPOSITORY)
    private readonly events: SessionEventRepositoryPort,
    private readonly payload: SessionEventPayloadDomainService,
    @Inject(SESSION_EVENT_LOG_LIMITS)
    private readonly limits: SessionEventLogLimits,
    @Inject(SESSION_DB) private readonly db: SessionDb,
    private readonly agents: AgentProviderService,
    private readonly storage: DeviceStorageService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-event-log" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    await this.trim();
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    this.disarm();
    await this.writing;
    await this.write();
  }

  public onApplicationShutdown(): void {
    if (this.late === 0) {
      return;
    }
    this.logger.warn(
      "session events arrived after the log closed and were lost",
      { count: this.late },
    );
    this.late = 0;
  }

  public record(record: SessionEventRecord): void {
    if (this.closed) {
      this.late += 1;
      return;
    }
    this.buffer.push(
      SessionEventAggregate.record({
        id: uuidV7(record.at),
        sessionId: record.sessionId,
        conversationId: record.conversationId,
        n: record.n,
        event: record.event,
        status: record.status,
        payload: this.payload.truncated(record.body),
        payloadBytes: record.bytes ?? this.payload.bytesOf(record.body),
        at: record.at,
      }),
    );
    if (this.buffer.length > this.limits.buffered) {
      this.buffer.shift();
      this.dropped += 1;
    }
    this.schedule();
  }

  public waitingOf(sessionIds: readonly string[]): SessionEventAggregate[] {
    const asked = new Set(sessionIds);
    return [...this.batch, ...this.buffer].filter(({ sessionId }) =>
      asked.has(sessionId),
    );
  }

  public async momentsOf(sessionId: string): Promise<SessionEventMoment[]> {
    const waiting = this.waitingOf([sessionId]).map((waits) => ({
      id: waits.id,
      event: waits.event,
      status: waits.status,
      at: waits.createdAt,
    }));
    const rows = await this.db
      .selectFrom("session_event")
      .select(["id", "event", "status", "created_at"])
      .where("session_id", "=", sessionId)
      .orderBy("id", "desc")
      .limit(MOMENTS)
      .execute();
    const written = rows.map((row) => ({
      id: row.id,
      event: row.event,
      status: row.status,
      at: row.created_at,
    }));
    const moments = new Map(
      [...written, ...waiting].map(({ id, ...moment }) => [id, moment]),
    );
    return [...moments]
      .toSorted(([one], [other]) => (one < other ? -1 : 1))
      .slice(-MOMENTS)
      .map(([, moment]) => moment);
  }

  public async lastRepliesOf(
    conversations: readonly SessionConversationPlace[],
  ): Promise<HeardConversation[]> {
    const names = this.agents.eventNamesOf(REPLY_EVENTS);
    const endNames = this.agents.eventNamesOf([REPLY_END_EVENT]);
    const waiting = [...this.batch, ...this.buffer]
      .filter(({ event }) => names.includes(event))
      .map(({ sessionId, conversationId, event, createdAt }) => ({
        sessionId,
        conversationId,
        event,
        at: createdAt,
      }));
    const written = await readList(
      conversations.map(({ sessionId }) => sessionId),
      (asked) =>
        this.db
          .selectFrom("session_event")
          .select(["session_id", "conversation_id", "event", "created_at"])
          .where("id", "in", (eb) =>
            eb
              .selectFrom("session_event")
              .select(({ fn }) => fn.max("id").as("id"))
              .where("session_id", "in", asked)
              .where("event", "in", names)
              .groupBy(["session_id", "conversation_id", "event"]),
          )
          .execute(),
    );
    const replies = Map.groupBy(
      [
        ...waiting,
        ...written.map((row) => ({
          sessionId: row.session_id,
          conversationId: row.conversation_id,
          event: row.event,
          at: row.created_at,
        })),
      ],
      ({ sessionId }) => sessionId,
    );
    const heard = conversations.map((place) => {
      const { sessionId, conversationId } = place;
      const inIt = (replies.get(sessionId) ?? []).filter(
        (reply) => (reply.conversationId ?? conversationId) === conversationId,
      );
      return {
        place,
        lastReplyAt: lastOf(inIt),
        lastEndAt: lastOf(inIt.filter(({ event }) => endNames.includes(event))),
      };
    });
    const heardSince = await this.heardSince(
      heard.flatMap(({ place, lastReplyAt }) =>
        lastReplyAt === null ? [place.startedAt] : [],
      ),
    );
    return heard.map(({ place, lastReplyAt, lastEndAt }) => {
      const { sessionId, conversationId, startedAt } = place;
      const isWhollyHeard = this.isHeard(place) && startedAt >= heardSince;
      return {
        sessionId,
        conversationId,
        lastReplyAt: lastReplyAt ?? (isWhollyHeard ? "never" : "unknown"),
        lastEndAt,
      };
    });
  }

  public recordExit(
    { id, conversationId }: { id: string; conversationId: string },
    { exit, status, at }: SessionEnd,
  ): void {
    this.record({
      sessionId: id,
      conversationId,
      status,
      at,
      n: PROCESS_EXIT_N,
      event: PROCESS_EXIT_EVENT,
      body: exit,
      bytes: null,
    });
  }

  private isHeard({ agent }: SessionConversationPlace): boolean {
    return (this.agents.find(agent)?.sessions?.status ?? null) !== null;
  }

  private async heardSince(startedAt: readonly Date[]): Promise<Date> {
    const oldest = await this.db
      .selectFrom("session_event")
      .select("created_at")
      .orderBy("id")
      .limit(1)
      .executeTakeFirst();
    if (oldest === undefined) {
      return EVERYTHING_HEARD;
    }
    const bound = await this.storage.eventsBound();
    const hasGaps = bound.type !== "unreadable" && bound.pinned.length > 0;
    if (!hasGaps && startedAt.every((start) => start >= oldest.created_at)) {
      return EVERYTHING_HEARD;
    }
    const isLatest = bound.type === "latest";
    const last =
      hasGaps || isLatest
        ? await this.oldestOf(isLatest ? this.limits.kept : this.limits.ceiling)
        : oldest.created_at;
    const from = hasGaps || last === null ? last : oldest.created_at;
    if (isLatest) {
      return from ?? EVERYTHING_HEARD;
    }
    const days = bound.type === "age" ? bound.days : SHORTEST_DAYS;
    const since = this.clock.now().getTime() - days * DAY_MS;
    return new Date(Math.max(since, from?.getTime() ?? 0));
  }

  private async oldestOf(newest: number): Promise<Date | null> {
    const row = await this.db
      .selectFrom("session_event")
      .select("created_at")
      .orderBy("id", "desc")
      .limit(1)
      .offset(newest - 1)
      .executeTakeFirst();
    return row?.created_at ?? null;
  }

  private schedule(): void {
    if (this.writing !== null || this.buffer.length === 0) {
      return;
    }
    if (this.buffer.length >= this.limits.batch) {
      this.flush();
      return;
    }
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.limits.waitMs).unref();
  }

  private flush(): void {
    this.disarm();
    this.writing = this.write().finally(() => {
      this.writing = null;
      if (!this.closed) {
        this.schedule();
      }
    });
  }

  private disarm(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async write(): Promise<void> {
    const batch = this.buffer;
    this.buffer = [];
    this.batch = batch;
    this.warnOfDropped();
    if (batch.length === 0) {
      return;
    }
    try {
      await this.events.save(batch);
    } catch (error) {
      this.logger.error("a batch of session events could not be written", {
        count: batch.length,
        err: error,
      });
      return;
    } finally {
      this.batch = [];
    }
    this.sinceTrim += batch.length;
    if (this.sinceTrim >= this.limits.trimEvery) {
      this.sinceTrim = 0;
      await this.trim();
    }
  }

  private warnOfDropped(): void {
    if (this.dropped === 0) {
      return;
    }
    this.logger.warn("session events were dropped while the log was busy", {
      count: this.dropped,
    });
    this.dropped = 0;
  }

  private async trim(): Promise<void> {
    try {
      const bound = await this.storage.eventsBound();
      if (bound.type !== "unreadable") {
        await this.events.deleteBeyond(
          bound.type === "latest" ? this.limits.kept : this.limits.ceiling,
          bound.pinned,
        );
      }
    } catch (error) {
      this.logger.error("the oldest session events could not be deleted", {
        err: error,
      });
    }
  }
}
