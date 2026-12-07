import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import { BackoffRetry } from "@repo/core/libs/async/backoff-retry";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type {
  LogFields,
  LoggerPort,
} from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  PreferenceService,
  type WriteIdentity,
} from "@repo/core/modules/preference/preference.service";
import type {
  DocumentContent,
  DocumentUpload,
  PokeListener,
  PokeWatch,
  PullResult,
  PullWindow,
  PushBatch,
  ServerDocument,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import type { SyncLinkFacts } from "@repo/core/modules/sync/domain/sync-status/sync-status.types";
import type {
  SyncAnswer,
  SyncDocumentPutInput,
  SyncDocumentReadInput,
  SyncDocumentsInput,
  SyncFailure,
  SyncMode,
  SyncPullInput,
  SyncPushed,
  SyncPushInput,
  SyncSnapshot,
  SyncSessionStatus,
} from "@repo/core/modules/sync/services/sync-session/sync-session.types";

export type SyncServer = Pick<
  ServerService,
  | "sessionState"
  | "link"
  | "incompatibility"
  | "membership"
  | "pushMutations"
  | "pullChanges"
  | "watchPokes"
  | "putDocument"
  | "listDocuments"
  | "readDocument"
>;

export type SyncPreferences = Pick<PreferenceService, "localIdentity">;

export interface SyncLogging {
  child(bindings: LogFields): Pick<LoggerPort, "warn">;
}

function failureOf(error: unknown): SyncFailure {
  if (error instanceof ServerTooManyAttemptsException) {
    return { ok: false, failure: "busy", retryAfterMs: error.retryAfterMs };
  }
  if (error instanceof ServerSessionEndedException) {
    return { ok: false, failure: "unauthorized" };
  }
  return { ok: false, failure: "unreachable" };
}

type SessionState = Awaited<ReturnType<SyncServer["sessionState"]>>;

interface SessionRoute<Value> {
  identity: WriteIdentity;
  solo: () => Promise<SyncAnswer<Value>>;
  server: () => Promise<SyncAnswer<Value>>;
}

const DETACHED: SyncFailure = { ok: false, failure: "detached" };

const UNREACHABLE: SyncFailure = { ok: false, failure: "unreachable" };

export const UNREADABLE_SESSION_RETRY = { firstMs: 5_000, ceilingMs: 300_000 };

async function attempt<Value>(
  call: () => Promise<Value>,
): Promise<SyncAnswer<Value>> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    return failureOf(error);
  }
}

function sameIdentity(
  identity: WriteIdentity,
  other: WriteIdentity | null,
): boolean {
  return identity.orgId === other?.orgId && identity.owner === other.owner;
}

@Injectable()
export class SyncSessionService implements BeforeApplicationShutdown {
  private readonly logger: Pick<LoggerPort, "warn">;
  private readonly sessionReread = new BackoffRetry(() => {
    void this.sessionState();
  }, UNREADABLE_SESSION_RETRY);
  private waitsForKeychain = false;

  public constructor(
    @Inject(ServerService) private readonly server: SyncServer,
    @Inject(PreferenceService) private readonly preferences: SyncPreferences,
    private readonly clock: ClockService,
    @Inject(LoggingService) logging: SyncLogging,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public beforeApplicationShutdown(): void {
    this.sessionReread.dispose();
  }

  private async sessionState(): Promise<SessionState> {
    const state = await this.server.sessionState();
    if (state !== "unreadable") {
      this.waitsForKeychain = false;
      this.sessionReread.succeeded();
      return state;
    }
    if (!this.waitsForKeychain) {
      this.waitsForKeychain = true;
      this.logger.warn(
        "the keychain did not read the session, so the sync waits and reads it again",
      );
    }
    this.sessionReread.failed();
    return state;
  }

  private async asSessionAllows<Value>({
    identity,
    solo,
    server,
  }: SessionRoute<Value>): Promise<SyncAnswer<Value>> {
    const state = await this.sessionState();
    if (state === "signed-out") {
      return solo();
    }
    if (state === "unreadable") {
      return UNREACHABLE;
    }
    return sameIdentity(identity, await this.memberIdentity())
      ? server()
      : DETACHED;
  }

  public async mode(): Promise<SyncMode> {
    return (await this.sessionState()) === "signed-out"
      ? "solo"
      : "organisation";
  }

  public async snapshot(): Promise<SyncSnapshot> {
    const state = await this.sessionState();
    if (state === "signed-out") {
      return this.soloSnapshot();
    }
    return state === "unreadable"
      ? { mode: "organisation", identity: null, unreadable: true }
      : this.organisationSnapshot();
  }

  private async soloSnapshot(): Promise<SyncSnapshot> {
    return {
      mode: "solo",
      identity: await this.preferences.localIdentity(this.clock.now()),
      unreadable: false,
    };
  }

  private async organisationSnapshot(): Promise<SyncSnapshot> {
    return {
      mode: "organisation",
      identity: await this.memberIdentity(),
      unreadable: false,
    };
  }

  public async push({
    identity,
    batch,
  }: SyncPushInput): Promise<SyncAnswer<SyncPushed>> {
    return sameIdentity(identity, await this.memberIdentity())
      ? this.pushToServer(batch)
      : { ok: false, failure: "detached" };
  }

  private async pushToServer(
    batch: PushBatch,
  ): Promise<SyncAnswer<SyncPushed>> {
    try {
      const answer = await this.server.pushMutations(batch);
      return answer.kind === "out-of-order"
        ? {
            ok: false,
            failure: "out-of-order",
            lastMutationId: answer.lastMutationId,
          }
        : {
            ok: true,
            value: {
              lastMutationId: answer.lastMutationId,
              results: answer.results,
              reached: answer.reached,
            },
          };
    } catch (error) {
      return failureOf(error);
    }
  }

  public async pull({
    identity,
    window,
  }: SyncPullInput): Promise<SyncAnswer<PullResult>> {
    return this.asSessionAllows({
      identity,
      solo: () => this.pullSolo(window),
      server: () => this.pullFromServer(window),
    });
  }

  private pullSolo(window: PullWindow): Promise<SyncAnswer<PullResult>> {
    return Promise.resolve({
      ok: true,
      value: {
        changes: [],
        cursor: window.after,
        reached: 0,
        more: false,
        directory: null,
      },
    });
  }

  private async pullFromServer(
    window: PullWindow,
  ): Promise<SyncAnswer<PullResult>> {
    return attempt(() => this.server.pullChanges(window));
  }

  public async putDocument({
    identity,
    upload,
  }: SyncDocumentPutInput): Promise<SyncAnswer<boolean>> {
    return sameIdentity(identity, await this.memberIdentity())
      ? this.putDocumentToServer(upload)
      : DETACHED;
  }

  private putDocumentToServer(
    upload: DocumentUpload,
  ): Promise<SyncAnswer<boolean>> {
    return attempt(() => this.server.putDocument(upload));
  }

  public async documents({
    identity,
    taskId,
  }: SyncDocumentsInput): Promise<SyncAnswer<ServerDocument[]>> {
    return this.asSessionAllows({
      identity,
      solo: () => this.documentsSolo(),
      server: () => this.documentsFromServer(taskId),
    });
  }

  private documentsSolo(): Promise<SyncAnswer<ServerDocument[]>> {
    return Promise.resolve({ ok: true, value: [] });
  }

  private documentsFromServer(
    taskId: string,
  ): Promise<SyncAnswer<ServerDocument[]>> {
    return attempt(() => this.server.listDocuments(taskId));
  }

  public async readDocument({
    identity,
    id,
  }: SyncDocumentReadInput): Promise<SyncAnswer<DocumentContent | null>> {
    return this.asSessionAllows({
      identity,
      solo: () => this.readDocumentSolo(),
      server: () => this.readDocumentFromServer(id),
    });
  }

  private readDocumentSolo(): Promise<SyncAnswer<DocumentContent | null>> {
    return Promise.resolve({ ok: true, value: null });
  }

  private readDocumentFromServer(
    id: string,
  ): Promise<SyncAnswer<DocumentContent | null>> {
    return attempt(() => this.server.readDocument(id));
  }

  public watch(listener: PokeListener): PokeWatch {
    const watched: { closed: boolean; watch: PokeWatch | null } = {
      closed: false,
      watch: null,
    };
    this.server.watchPokes(listener).then(
      (watch) => {
        if (watch === null) {
          listener.closed("unreachable", null);
        } else if (watched.closed) {
          watch.close();
        } else {
          watched.watch = watch;
        }
      },
      (error: unknown) => {
        this.logger.warn("the server could not be watched for pokes", {
          err: error,
        });
        listener.closed("unreachable", null);
      },
    );
    return {
      close: () => {
        watched.closed = true;
        watched.watch?.close();
      },
    };
  }

  public async status(): Promise<SyncSessionStatus> {
    return { ...(await this.facts()), played: null };
  }

  private async facts(): Promise<SyncLinkFacts> {
    const state = await this.sessionState();
    if (state === "unreadable") {
      return { connected: true, link: "unreachable", compatible: true };
    }
    const connected = state === "signed-in";
    const incompatibility = await this.server.incompatibility();
    const named = !connected || (await this.server.membership()) !== null;
    return {
      connected,
      link: this.server.link() === "unreachable" ? "unreachable" : "reachable",
      compatible: incompatibility === null && named,
    };
  }

  private async memberIdentity(): Promise<WriteIdentity | null> {
    const membership = await this.server.membership();
    return membership === null
      ? null
      : { orgId: membership.organisationId, owner: membership.memberId };
  }
}
