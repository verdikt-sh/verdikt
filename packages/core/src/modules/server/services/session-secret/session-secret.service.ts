import { Injectable } from "@nestjs/common";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";
import { SESSION_JSON } from "@repo/core/modules/server/domain/server/server.catalog";
import type {
  ServerIncompatibility,
  ServerSession,
} from "@repo/core/modules/server/domain/server/server.types";

const SESSIONS_SECRET = "server-sessions";

const SINGLE_SESSION_SECRET = "server-session";

type StoredSessions = ReturnType<typeof SESSION_JSON.parse>;

export interface KeptSession {
  session: ServerSession;
  incompatibility: ServerIncompatibility | null;
}

export interface SessionWrite {
  orgId: string;
  kept: KeptSession;
  current: () => boolean;
  onKept: (() => void) | null;
}

export type SessionWritten = "kept" | "unkept" | "dropped";

@Injectable()
export class SessionSecretService {
  private writing: Promise<unknown> = Promise.resolve();
  private stored: StoredSessions | null = null;

  public constructor(
    private readonly secrets: SecretStoreService,
    private readonly logger: LoggingService,
  ) {}

  public async read(): Promise<ReadonlyMap<string, KeptSession> | null> {
    const stored = await this.readStored();
    if (stored === null) {
      return null;
    }
    this.stored ??= stored;
    return new Map(
      Object.entries(stored).map(([orgId, { incompatibility, ...session }]) => [
        orgId,
        { session, incompatibility },
      ]),
    );
  }

  public write({
    orgId,
    kept,
    current,
    onKept,
  }: SessionWrite): Promise<SessionWritten> {
    return this.inTurn(async () => {
      if (!current()) {
        return "dropped";
      }
      const next = {
        ...(await this.known()),
        [orgId]: { ...kept.session, incompatibility: kept.incompatibility },
      };
      const written = await this.secrets.set(
        SESSIONS_SECRET,
        SESSION_JSON.stringify(next),
      );
      if (written) {
        this.stored = next;
      }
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

  public forget(orgId: string): Promise<void> {
    return this.inTurn(async () => {
      const next = Object.fromEntries(
        Object.entries(await this.known()).filter(([kept]) => kept !== orgId),
      );
      this.stored = next;
      if (Object.keys(next).length === 0) {
        await this.secrets.forget(SESSIONS_SECRET);
        return;
      }
      if (
        !(await this.secrets.set(SESSIONS_SECRET, SESSION_JSON.stringify(next)))
      ) {
        this.logger.warn("the keychain did not forget a server session");
      }
    });
  }

  private async known(): Promise<StoredSessions> {
    this.stored ??= (await this.readStored()) ?? {};
    return this.stored;
  }

  private async readStored(): Promise<StoredSessions | null> {
    const text = await this.secrets.get(SESSIONS_SECRET);
    if (text !== null) {
      return this.parse(text);
    }
    const single = await this.secrets.get(SINGLE_SESSION_SECRET);
    if (single === null) {
      return null;
    }
    const migrated = this.parse(single);
    if (migrated === null) {
      return null;
    }
    if (
      await this.secrets.set(SESSIONS_SECRET, SESSION_JSON.stringify(migrated))
    ) {
      await this.secrets.forget(SINGLE_SESSION_SECRET);
    }
    return migrated;
  }

  private parse(text: string): StoredSessions | null {
    try {
      return SESSION_JSON.parse(text);
    } catch (error) {
      this.logger.warn("the kept server sessions could not be read", {
        err: error,
      });
      return null;
    }
  }

  private inTurn<Result>(write: () => Promise<Result>): Promise<Result> {
    const run = this.writing.then(write);
    this.writing = run.catch(() => undefined);
    return run;
  }
}
