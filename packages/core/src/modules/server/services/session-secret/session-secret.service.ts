import { Injectable } from "@nestjs/common";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";
import { SESSION_JSON } from "@repo/core/modules/server/domain/server/server.catalog";
import type {
  ServerIncompatibility,
  ServerSession,
} from "@repo/core/modules/server/domain/server/server.types";

const SESSION_SECRET = "server-session";

export interface KeptSession {
  session: ServerSession;
  incompatibility: ServerIncompatibility | null;
}

export type SessionRead =
  | { state: "kept"; kept: KeptSession }
  | { state: "absent" }
  | { state: "unreadable" };

export type SessionReadAgain = SessionRead & { recovered: boolean };

const ABSENT: SessionRead = { state: "absent" };

export interface SessionWrite {
  kept: KeptSession;
  current: () => boolean;
  onKept: (() => void) | null;
}

export type SessionWritten = "kept" | "unkept" | "dropped";

@Injectable()
export class SessionSecretService {
  private writing: Promise<unknown> = Promise.resolve();
  private lastUnreadable = false;
  private generation = 0;

  public constructor(
    private readonly secrets: SecretStoreService,
    private readonly logger: LoggingService,
  ) {}

  public unreadable(): boolean {
    return this.lastUnreadable;
  }

  public async read(): Promise<SessionReadAgain> {
    const generation = this.generation;
    const read = await this.parsed();
    if (generation !== this.generation) {
      return { ...read, recovered: false };
    }
    const unreadable = read.state === "unreadable";
    const recovered = this.lastUnreadable && !unreadable;
    this.lastUnreadable = unreadable;
    return { ...read, recovered };
  }

  private async parsed(): Promise<SessionRead> {
    const read = await this.secrets.get(SESSION_SECRET);
    if (read.state !== "kept") {
      return read;
    }
    try {
      const { incompatibility, ...session } = SESSION_JSON.parse(read.value);
      return { state: "kept", kept: { session, incompatibility } };
    } catch (error) {
      this.logger.warn("the kept server session could not be read", {
        err: error,
      });
      return ABSENT;
    }
  }

  public write({
    kept,
    current,
    onKept,
  }: SessionWrite): Promise<SessionWritten> {
    return this.inTurn(async () => {
      if (!current()) {
        return "dropped";
      }
      const written = await this.secrets.set(
        SESSION_SECRET,
        SESSION_JSON.stringify({
          ...kept.session,
          incompatibility: kept.incompatibility,
        }),
      );
      if (!current()) {
        return "dropped";
      }
      if (!written) {
        return "unkept";
      }
      if (onKept !== null) {
        onKept();
      }
      return "kept";
    });
  }

  public forget(): Promise<void> {
    this.generation += 1;
    this.lastUnreadable = false;
    return this.inTurn(() => this.secrets.forget(SESSION_SECRET));
  }

  private inTurn<Result>(write: () => Promise<Result>): Promise<Result> {
    const run = this.writing.then(write);
    this.writing = run.catch(() => undefined);
    return run;
  }
}
