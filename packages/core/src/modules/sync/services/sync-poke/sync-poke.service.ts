import { Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  PokeClosure,
  PokeWatch,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  atLeast,
  LIVE_UPDATES_OFF_AFTER,
  SOCKET_HELD_MS,
  SOCKET_RETRY_DELAYS_MS,
  SOCKET_RETRY_LAST_MS,
  spread,
} from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";

interface Retrying {
  attempts: number;
  timer: NodeJS.Timeout | null;
  dueAt: number;
}

interface Watched {
  ended: boolean;
  watch: PokeWatch | null;
  openedOn: number | null;
  heardAt: number | null;
}

interface ChannelDeps {
  sync: SyncSessionService;
  server: ServerService;
  logger: LoggerPort;
}

class PokeChannel {
  private current: Watched | null = null;
  private highest = 0;
  private unpulled = true;
  private retrying: Retrying | null = null;

  public constructor(
    private readonly orgId: string,
    private readonly deps: ChannelDeps,
  ) {}

  public get latestSeq(): number {
    return this.highest;
  }

  public get reconnecting(): boolean {
    return this.retrying !== null && this.current?.openedOn == null;
  }

  public get hears(): boolean {
    return (
      !this.reconnecting ||
      (this.retrying?.attempts ?? 0) < LIVE_UPDATES_OFF_AFTER
    );
  }

  public behind(cursor: number): boolean {
    return this.unpulled || this.highest > cursor;
  }

  public pulled(): void {
    this.unpulled = false;
  }

  public announced(seq: number): void {
    this.highest = Math.max(this.highest, seq);
  }

  public rolledBack(): void {
    this.highest = 0;
    this.unpulled = true;
  }

  public open(wake: (firstHeard: boolean) => void): void {
    if (this.current !== null) {
      return;
    }
    const current: Watched = {
      ended: false,
      watch: null,
      openedOn: null,
      heardAt: null,
    };
    this.current = current;
    this.unpulled = true;
    current.watch = this.deps.sync.watch({
      orgId: this.orgId,
      listener: {
        poke: (seq) => {
          if (current.ended) {
            return;
          }
          wake(this.heard(current, seq));
        },
        closed: (why, retryAfterMs) => {
          if (current.ended) {
            return;
          }
          this.end(current);
          if (this.untilHeld(current) === 0) {
            this.stopRetrying();
          }
          this.closed(why, retryAfterMs);
        },
      },
    });
  }

  public close(): void {
    this.highest = 0;
    this.unpulled = true;
    this.stopRetrying();
    if (this.current === null) {
      return;
    }
    const current = this.current;
    this.end(current);
    current.watch?.close();
  }

  private heard(current: Watched, seq: number): boolean {
    this.highest = Math.max(this.highest, seq);
    if (current.openedOn === null) {
      current.openedOn = seq;
      current.heardAt = performance.now();
      return true;
    }
    if (seq > current.openedOn) {
      this.stopRetrying();
    }
    return false;
  }

  private untilHeld({ heardAt }: Watched): number | null {
    return heardAt === null
      ? null
      : Math.max(0, heardAt + SOCKET_HELD_MS - performance.now());
  }

  private end(current: Watched): void {
    current.ended = true;
    if (this.current === current) {
      this.current = null;
    }
  }

  private closed(why: PokeClosure, retryAfterMs: number | null): void {
    this.deps.logger.info("the poke socket closed", { why });
    if (this.retrying === null) {
      this.retrying = { attempts: 0, timer: null, dueAt: 0 };
      this.attempt(this.retrying);
    }
    if (retryAfterMs !== null) {
      this.waitBeforeRetry(retryAfterMs);
    }
  }

  private attempt(retrying: Retrying): void {
    this.deps.server.check(this.orgId).catch((error: unknown) => {
      this.deps.logger.warn("the server could not be checked", { err: error });
    });
    const delay =
      SOCKET_RETRY_DELAYS_MS[retrying.attempts] ?? SOCKET_RETRY_LAST_MS;
    retrying.attempts += 1;
    this.schedule(retrying, spread(delay, Math.random()));
  }

  private schedule(retrying: Retrying, delay: number): void {
    if (retrying.timer !== null) {
      clearTimeout(retrying.timer);
    }
    retrying.dueAt = performance.now() + delay;
    retrying.timer = setTimeout(() => {
      retrying.timer = null;
      this.retry(retrying);
    }, delay);
    retrying.timer.unref();
  }

  private waitBeforeRetry(retryAfterMs: number): void {
    const retrying = this.retrying;
    if (retrying?.timer == null) {
      return;
    }
    const due = Math.max(0, retrying.dueAt - performance.now());
    this.schedule(retrying, atLeast(due, retryAfterMs));
  }

  private retry(retrying: Retrying): void {
    if (this.retrying !== retrying) {
      return;
    }
    const untilHeld = this.current && this.untilHeld(this.current);
    if (untilHeld === null) {
      this.attempt(retrying);
    } else if (untilHeld === 0) {
      this.retrying = null;
    } else {
      this.schedule(retrying, untilHeld);
    }
  }

  private stopRetrying(): void {
    if (this.retrying !== null && this.retrying.timer !== null) {
      clearTimeout(this.retrying.timer);
    }
    this.retrying = null;
  }
}

@Injectable()
export class SyncPokeService {
  private readonly channels = new Map<string, PokeChannel>();
  private readonly deps: ChannelDeps;

  public constructor(
    sync: SyncSessionService,
    server: ServerService,
    logging: LoggingService,
  ) {
    this.deps = { sync, server, logger: logging.child({ context: "sync" }) };
  }

  public latestSeq(orgId: string): number {
    return this.channels.get(orgId)?.latestSeq ?? 0;
  }

  public reconnecting(orgId: string): boolean {
    return this.channels.get(orgId)?.reconnecting ?? false;
  }

  public hears(orgId: string): boolean {
    return this.channels.get(orgId)?.hears ?? true;
  }

  public behind(orgId: string, cursor: number): boolean {
    return this.channels.get(orgId)?.behind(cursor) ?? true;
  }

  public pulled(orgId: string): void {
    this.channelOf(orgId).pulled();
  }

  public announced(orgId: string, seq: number): void {
    this.channelOf(orgId).announced(seq);
  }

  public rolledBack(orgId: string): void {
    this.channels.get(orgId)?.rolledBack();
  }

  public open(orgId: string, wake: (firstHeard: boolean) => void): void {
    this.channelOf(orgId).open(wake);
  }

  public close(orgId: string): void {
    this.channels.get(orgId)?.close();
    this.channels.delete(orgId);
  }

  public closeAll(): void {
    for (const orgId of this.channels.keys()) {
      this.close(orgId);
    }
  }

  private channelOf(orgId: string): PokeChannel {
    const known = this.channels.get(orgId);
    if (known !== undefined) {
      return known;
    }
    const channel = new PokeChannel(orgId, this.deps);
    this.channels.set(orgId, channel);
    return channel;
  }
}
