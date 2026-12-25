import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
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
import type {
  SessionExit,
  SessionStatus,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  SESSION_EVENT_LOG_LIMITS,
  type SessionEventLogLimits,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.config";

const MOMENTS = 40;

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

  public async momentsOf(sessionId: string): Promise<SessionEventMoment[]> {
    const waiting = this.waitingOf(sessionId).map((waits) => ({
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

  private waitingOf(sessionId: string): SessionEventAggregate[] {
    return [...this.batch, ...this.buffer].filter(
      (event) => event.sessionId === sessionId,
    );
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
      await this.events.deleteBeyond(this.limits.kept);
    } catch (error) {
      this.logger.error("the oldest session events could not be deleted", {
        err: error,
      });
    }
  }
}
