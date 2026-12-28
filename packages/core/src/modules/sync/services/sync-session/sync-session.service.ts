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
  PokeWatch,
  PullResult,
  PullWindowInput,
  SentDocument,
  ServerDocument,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerCallFailedException,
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
  OrganisationDocument,
  OrganisationPull,
  OrganisationPush,
  OrganisationTask,
  OrganisationUpload,
  SyncPullInput,
  SyncPushed,
  SyncPushInput,
  SyncSessionStatus,
  SyncWatchInput,
} from "@repo/core/modules/sync/services/sync-session/sync-session.types";
import {
  type DocumentSettings,
  LEGACY_DOCUMENT_SETTINGS,
} from "@repo/server-contract/document-path";

export type SyncServer = Pick<
  ServerService,
  | "sessionState"
  | "connections"
  | "connection"
  | "membership"
  | "shownOrganisation"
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
  if (error instanceof ServerCallFailedException) {
    return { ok: false, failure: "failed", cause: error.failure };
  }
  if (error instanceof ServerSessionEndedException) {
    return { ok: false, failure: "unauthorized" };
  }
  return { ok: false, failure: "unreachable" };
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
    void this.unreadable();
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

  public async unreadable(): Promise<boolean> {
    const state = await this.server.sessionState();
    if (state !== "unreadable") {
      this.waitsForKeychain = false;
      this.sessionReread.succeeded();
      return false;
    }
    if (!this.waitsForKeychain) {
      this.waitsForKeychain = true;
      this.logger.warn(
        "the keychain did not read the session, so the sync waits and reads it again",
      );
    }
    this.sessionReread.failed();
    return true;
  }

  public async organisations(): Promise<string[]> {
    return (await this.server.connections()).map(({ orgId }) => orgId);
  }

  public shown(): Promise<string | null> {
    return this.server.shownOrganisation();
  }

  public localIdentity(): Promise<WriteIdentity> {
    return this.preferences.localIdentity(this.clock.now());
  }

  public async push({
    identity,
    batch,
    signal,
  }: SyncPushInput): Promise<SyncAnswer<SyncPushed>> {
    return sameIdentity(identity, await this.memberIdentity(identity.orgId))
      ? this.pushToServer({ orgId: identity.orgId, batch, signal })
      : { ok: false, failure: "detached" };
  }

  private async pushToServer(
    push: OrganisationPush,
  ): Promise<SyncAnswer<SyncPushed>> {
    try {
      const answer = await this.server.pushMutations(push);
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
    signal,
  }: SyncPullInput): Promise<SyncAnswer<PullResult>> {
    if (!(await this.connected(identity.orgId))) {
      return (await this.unreadable()) ? UNREACHABLE : this.pullNothing(window);
    }
    return sameIdentity(identity, await this.memberIdentity(identity.orgId))
      ? this.pullFromServer({ orgId: identity.orgId, window, signal })
      : { ok: false, failure: "detached" };
  }

  private pullNothing(
    window: PullWindowInput,
  ): Promise<SyncAnswer<PullResult>> {
    return Promise.resolve({
      ok: true,
      value: {
        changes: [],
        cursor: window.after,
        reached: window.after,
        more: false,
        directory: null,
        storage: null,
        history: null,
      },
    });
  }

  private async pullFromServer(
    pull: OrganisationPull,
  ): Promise<SyncAnswer<PullResult>> {
    return attempt(() => this.server.pullChanges(pull));
  }

  public async putDocument({
    identity,
    ...put
  }: SyncDocumentPutInput): Promise<SyncAnswer<SentDocument>> {
    return sameIdentity(identity, await this.memberIdentity(identity.orgId))
      ? this.putDocumentToServer({ orgId: identity.orgId, ...put })
      : DETACHED;
  }

  private putDocumentToServer(
    put: OrganisationUpload,
  ): Promise<SyncAnswer<SentDocument>> {
    return attempt(() => this.server.putDocument(put));
  }

  public async documents({
    identity,
    taskId,
  }: SyncDocumentsInput): Promise<SyncAnswer<ServerDocument[]>> {
    if (!(await this.connected(identity.orgId))) {
      return (await this.unreadable()) ? UNREACHABLE : this.listNoDocuments();
    }
    return sameIdentity(identity, await this.memberIdentity(identity.orgId))
      ? this.documentsFromServer({ orgId: identity.orgId, taskId })
      : DETACHED;
  }

  private listNoDocuments(): Promise<SyncAnswer<ServerDocument[]>> {
    return Promise.resolve({ ok: true, value: [] });
  }

  private documentsFromServer(
    listed: OrganisationTask,
  ): Promise<SyncAnswer<ServerDocument[]>> {
    return attempt(() => this.server.listDocuments(listed));
  }

  public async readDocument({
    identity,
    id,
  }: SyncDocumentReadInput): Promise<SyncAnswer<DocumentContent | null>> {
    if (!(await this.connected(identity.orgId))) {
      return (await this.unreadable()) ? UNREACHABLE : this.readNoDocument();
    }
    return sameIdentity(identity, await this.memberIdentity(identity.orgId))
      ? this.readDocumentFromServer({ orgId: identity.orgId, id })
      : DETACHED;
  }

  private readNoDocument(): Promise<SyncAnswer<DocumentContent | null>> {
    return Promise.resolve({ ok: true, value: null });
  }

  private readDocumentFromServer(
    read: OrganisationDocument,
  ): Promise<SyncAnswer<DocumentContent | null>> {
    return attempt(() => this.server.readDocument(read));
  }

  public watch({ orgId, listener }: SyncWatchInput): PokeWatch {
    const watched: { closed: boolean; watch: PokeWatch | null } = {
      closed: false,
      watch: null,
    };
    this.server.watchPokes({ orgId, listener }).then(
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

  public async status(orgId: string | null): Promise<SyncSessionStatus> {
    return { ...(await this.facts(orgId)), played: null };
  }

  private async facts(orgId: string | null): Promise<SyncLinkFacts> {
    const connection =
      orgId === null ? null : await this.server.connection(orgId);
    if (orgId === null || connection === null) {
      if (await this.unreadable()) {
        return { connected: true, link: "unreachable", compatible: true };
      }
      return { connected: false, link: "reachable", compatible: true };
    }
    const named = (await this.server.membership(orgId)) !== null;
    return {
      connected: true,
      link: connection.link === "unreachable" ? "unreachable" : "reachable",
      compatible: connection.incompatibility === null && named,
    };
  }

  public async documentSettings(orgId: string): Promise<DocumentSettings> {
    const connection = await this.server.connection(orgId);
    return connection?.session.documents ?? LEGACY_DOCUMENT_SETTINGS;
  }

  public async memberIdentity(orgId: string): Promise<WriteIdentity | null> {
    const membership = await this.server.membership(orgId);
    return membership === null
      ? null
      : { orgId: membership.organisationId, owner: membership.memberId };
  }

  public async reachable(orgId: string): Promise<boolean> {
    return (await this.server.connection(orgId))?.link !== "unreachable";
  }

  private async connected(orgId: string): Promise<boolean> {
    return (await this.server.connection(orgId)) !== null;
  }
}
