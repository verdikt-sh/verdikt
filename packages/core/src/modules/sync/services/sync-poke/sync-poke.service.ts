import { Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  PokeClosure,
  PokeWatch,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";

const CHECKED_ON: ReadonlySet<PokeClosure> = new Set(["signed-out", "lost"]);

const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

const RETRY_AFTER_CEILING_MS = 120_000;

interface Retrying {
  attempts: number;
  timer: NodeJS.Timeout | null;
  dueAt: number;
}

interface Watched {
  ended: boolean;
  watch: PokeWatch | null;
  openedOn: number | null;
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
  private recovering = false;
  private retrying: Retrying | null = null;

  public constructor(
    private readonly orgId: string,
    private readonly deps: ChannelDeps,
  ) {}

  public get latestSeq(): number {
    return this.highest;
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

  public open(wake: () => void): void {
    if (this.current !== null) {
      return;
    }
    const current: Watched = { ended: false, watch: null, openedOn: null };
    this.current = current;
    this.unpulled = true;
    current.watch = this.deps.sync.watch({
      orgId: this.orgId,
      listener: {
        poke: (seq) => {
          if (current.ended) {
            return;
          }
          this.heard(current, seq);
          wake();
        },
        closed: (why, retryAfterMs) => {
          if (current.ended) {
            return;
          }
          this.end(current);
          this.closed(why, retryAfterMs);
        },
      },
    });
  }

  public close(): void {
    this.highest = 0;
    this.unpulled = true;
    this.recovering = false;
    this.stopRetrying();
    if (this.current === null) {
      return;
    }
    const current = this.current;
    this.end(current);
    current.watch?.close();
  }

  private heard(current: Watched, seq: number): void {
    this.highest = Math.max(this.highest, seq);
    if (current.openedOn === null) {
      current.openedOn = seq;
    } else if (seq > current.openedOn) {
      this.recovering = false;
      this.stopRetrying();
    }
  }

  private end(current: Watched): void {
    current.ended = true;
    if (this.current === current) {
      this.current = null;
    }
  }

  private closed(why: PokeClosure, retryAfterMs: number | null): void {
    this.deps.logger.info("the poke socket closed", { why });
    if (retryAfterMs !== null) {
      this.waitBeforeRetry(retryAfterMs);
    }
    if (!CHECKED_ON.has(why)) {
      return;
    }
    if (this.recovering) {
      this.deps.logger.info(
        "the poke socket a check reopened closed before it heard a change, so it stays closed until the next trigger",
        { why },
      );
      return;
    }
    this.recovering = true;
    if (why === "lost") {
      this.retrying = { attempts: 0, timer: null, dueAt: 0 };
    }
    this.attempt();
  }

  private attempt(): void {
    this.deps.server.check(this.orgId).catch((error: unknown) => {
      this.deps.logger.warn("the server could not be checked", { err: error });
    });
    const retrying = this.retrying;
    if (retrying === null) {
      return;
    }
    retrying.attempts += 1;
    const delay = RETRY_DELAYS_MS[retrying.attempts - 1];
    if (delay === undefined) {
      this.deps.logger.info(
        "the server was checked six times since the poke socket was lost, so it stays closed until the next trigger",
      );
      this.retrying = null;
      this.recovering = false;
      return;
    }
    this.schedule(retrying, delay);
  }

  private schedule(retrying: Retrying, delay: number): void {
    if (retrying.timer !== null) {
      clearTimeout(retrying.timer);
    }
    retrying.dueAt = Date.now() + delay;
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
    const due = Math.max(0, retrying.dueAt - Date.now());
    this.schedule(
      retrying,
      Math.max(due, Math.min(retryAfterMs, RETRY_AFTER_CEILING_MS)),
    );
  }

  private retry(retrying: Retrying): void {
    if (this.retrying !== retrying) {
      return;
    }
    if (this.current !== null && this.current.openedOn !== null) {
      this.retrying = null;
      this.recovering = false;
      return;
    }
    this.attempt();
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

  public behind(orgId: string, cursor: number): boolean {
    return this.channels.get(orgId)?.behind(cursor) ?? true;
  }

  public pulled(orgId: string): void {
    this.channelOf(orgId).pulled();
  }

  public announced(orgId: string, seq: number): void {
    this.channelOf(orgId).announced(seq);
  }

  public open(orgId: string, wake: () => void): void {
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
