import { Inject, Injectable } from "@nestjs/common";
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
  | "hasSession"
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

const DETACHED: SyncFailure = { ok: false, failure: "detached" };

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
export class SyncSessionService {
  private readonly logger: Pick<LoggerPort, "warn">;

  public constructor(
    @Inject(ServerService) private readonly server: SyncServer,
    @Inject(PreferenceService) private readonly preferences: SyncPreferences,
    private readonly clock: ClockService,
    @Inject(LoggingService) logging: SyncLogging,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async mode(): Promise<SyncMode> {
    return (await this.server.hasSession()) ? "organisation" : "solo";
  }

  public async snapshot(): Promise<SyncSnapshot> {
    return (await this.server.hasSession())
      ? this.organisationSnapshot()
      : this.soloSnapshot();
  }

  private async soloSnapshot(): Promise<SyncSnapshot> {
    return {
      mode: "solo",
      identity: await this.preferences.localIdentity(this.clock.now()),
    };
  }

  private async organisationSnapshot(): Promise<SyncSnapshot> {
    return { mode: "organisation", identity: await this.memberIdentity() };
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
    if (!(await this.server.hasSession())) {
      return this.pullSolo(window);
    }
    return sameIdentity(identity, await this.memberIdentity())
      ? this.pullFromServer(window)
      : { ok: false, failure: "detached" };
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
    if (!(await this.server.hasSession())) {
      return this.documentsSolo();
    }
    return sameIdentity(identity, await this.memberIdentity())
      ? this.documentsFromServer(taskId)
      : DETACHED;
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
    if (!(await this.server.hasSession())) {
      return this.readDocumentSolo();
    }
    return sameIdentity(identity, await this.memberIdentity())
      ? this.readDocumentFromServer(id)
      : DETACHED;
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
    const connected = await this.server.hasSession();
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
