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

export type SessionsRead =
  | { state: "kept"; kept: ReadonlyMap<string, KeptSession> }
  | { state: "absent" }
  | { state: "unreadable" };

export type SessionsReadAgain = SessionsRead & { recovered: boolean };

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
  private lastUnreadable = false;
  private generation = 0;

  public constructor(
    private readonly secrets: SecretStoreService,
    private readonly logger: LoggingService,
  ) {}

  public unreadable(): boolean {
    return this.lastUnreadable;
  }

  public async read(): Promise<SessionsReadAgain> {
    const generation = this.generation;
    const read = await this.readStored();
    if (generation !== this.generation) {
      return { ...this.shown(read), recovered: false };
    }
    const unreadable = read.state === "unreadable";
    const recovered = this.lastUnreadable && !unreadable;
    this.lastUnreadable = unreadable;
    return { ...this.shown(read), recovered };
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
      const known = await this.known();
      if (known === null) {
        return current() ? "unkept" : "dropped";
      }
      const next = {
        ...known,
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

  public forget(orgId: string): Promise<boolean> {
    return this.forgetUnless(orgId, () => false);
  }

  public forgetUnless(orgId: string, keeps: () => boolean): Promise<boolean> {
    this.generation += 1;
    return this.inTurn(async () => {
      if (keeps()) {
        return false;
      }
      const next = Object.fromEntries(
        Object.entries((await this.known()) ?? {}).filter(
          ([kept]) => kept !== orgId,
        ),
      );
      this.stored = next;
      if (Object.keys(next).length === 0) {
        this.lastUnreadable = false;
        await this.secrets.forget(SESSIONS_SECRET);
        return true;
      }
      if (
        !(await this.secrets.set(SESSIONS_SECRET, SESSION_JSON.stringify(next)))
      ) {
        this.logger.warn("the keychain did not forget a server session");
      }
      return true;
    });
  }

  private shown(read: StoredRead): SessionsRead {
    if (read.state !== "kept") {
      return read;
    }
    this.stored ??= read.stored;
    return {
      state: "kept",
      kept: new Map(
        Object.entries(read.stored).map(
          ([orgId, { incompatibility, ...session }]) => [
            orgId,
            { session, incompatibility },
          ],
        ),
      ),
    };
  }

  private async known(): Promise<StoredSessions | null> {
    if (this.stored !== null) {
      return this.stored;
    }
    let read = await this.readStored();
    if (read.state === "unreadable") {
      if (!(await this.secrets.canKeep())) {
        return null;
      }
      read = await this.readStored();
    }
    this.stored = read.state === "kept" ? read.stored : {};
    return this.stored;
  }

  private async readStored(): Promise<StoredRead> {
    const read = await this.secrets.get(SESSIONS_SECRET);
    if (read.state === "kept") {
      return this.parse(read.value);
    }
    if (read.state === "unreadable") {
      return { state: "unreadable" };
    }
    const single = await this.secrets.get(SINGLE_SESSION_SECRET);
    if (single.state !== "kept") {
      return { state: single.state };
    }
    const migrated = this.parse(single.value);
    if (
      migrated.state === "kept" &&
      (await this.secrets.set(
        SESSIONS_SECRET,
        SESSION_JSON.stringify(migrated.stored),
      ))
    ) {
      await this.secrets.forget(SINGLE_SESSION_SECRET);
    }
    return migrated;
  }

  private parse(text: string): StoredRead {
    try {
      return { state: "kept", stored: SESSION_JSON.parse(text) };
    } catch (error) {
      this.logger.warn("the kept server sessions could not be read", {
        err: error,
      });
      return { state: "absent" };
    }
  }

  private inTurn<Result>(write: () => Promise<Result>): Promise<Result> {
    const run = this.writing.then(write);
    this.writing = run.catch(() => undefined);
    return run;
  }
}

type StoredRead =
  | { state: "kept"; stored: StoredSessions }
  | { state: "absent" }
  | { state: "unreadable" };
