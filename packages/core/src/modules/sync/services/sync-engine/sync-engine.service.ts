import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { RetryOnce } from "@repo/core/libs/async/retry-once";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import type { SyncOutbox, SyncRow } from "@repo/core/libs/sync/sync-outbox";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CommentThreadSavedEvent } from "@repo/core/modules/comment/domain/comment-thread/comment-thread-saved.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  PreferenceService,
  type WriteIdentity,
} from "@repo/core/modules/preference/preference.service";
import type {
  PushedMutation,
  SyncMutation,
  SyncMutationName,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { DocumentSavedEvent } from "@repo/core/modules/shareable-document/domain/document/document-saved.event";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import {
  PUSH_MUTATIONS_MAX,
  type SyncPushPage,
  SyncPushPageDomainService,
} from "@repo/core/modules/sync/domain/services/sync-push-page/sync-push-page.domain-service";
import { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import {
  nextUploadPhase,
  SYNC_UPLOAD_PHASES,
  type SyncUploadPhase,
  type SyncUploadPosition,
  type SyncUploadTotals,
} from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import type {
  Carried,
  PushInput,
  Pushed,
  UploadedPage,
  UploadPageInput,
} from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncPullService } from "@repo/core/modules/sync/services/sync-pull/sync-pull.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import type { SyncPushed } from "@repo/core/modules/sync/services/sync-session/sync-session.types";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";

type SyncTrigger =
  | ServerStateChangedEvent
  | ServerCheckedEvent
  | TaskSavedEvent
  | CommentThreadSavedEvent
  | DocumentSavedEvent;

function refusedIds(rows: readonly SyncRow[], pushed: Pushed | null): string[] {
  return rows
    .filter((_row, index) => pushed?.outcomes[index] === "refused")
    .map(({ id }) => id);
}

function sentIn(phase: SyncUploadPhase, counted: number): SyncUploadTotals {
  return {
    tasks: phase === "tasks" ? counted : 0,
    documents: phase === "markdown" || phase === "html" ? counted : 0,
  };
}

const BUSY_RETRY = { unsaidMs: 5_000, ceilingMs: 120_000 };

function afterRow({ id, updatedAt }: SyncRow): SyncUploadPosition["after"] {
  return { updatedAt: new Date(updatedAt), id };
}

@EventsHandler(
  ServerStateChangedEvent,
  ServerCheckedEvent,
  TaskSavedEvent,
  CommentThreadSavedEvent,
  DocumentSavedEvent,
)
@Injectable()
export class SyncEngineService
  implements
    IEventHandler<SyncTrigger>,
    OnApplicationBootstrap,
    BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;
  private readonly runs = new CoalescedRun(() => this.runAndShow());
  private latest: Promise<void> = Promise.resolve();
  private closed = false;
  private readonly busy = new RetryOnce(() => {
    void this.wake();
  }, BUSY_RETRY);

  public constructor(
    private readonly sync: SyncSessionService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly outboxes: SyncOutboxesService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly statuses: SyncStatusService,
    private readonly pages: SyncPushPageDomainService,
    private readonly pokes: SyncPokeService,
    private readonly pulls: SyncPullService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public onApplicationBootstrap(): void {
    void this.wake();
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    this.busy.stop();
    this.pokes.close();
    await this.latest;
  }

  public handle(_event: SyncTrigger): Promise<void> {
    return this.wake();
  }

  public wake(): Promise<void> {
    this.busy.triggered();
    if (this.closed) {
      return Promise.resolve();
    }
    this.latest = this.runs.run().catch((error: unknown) => {
      this.logger.warn("the sync engine could not run", { err: error });
    });
    return this.latest;
  }

  private async runAndShow(): Promise<void> {
    if (this.closed) {
      return;
    }
    try {
      await this.showStatus();
      await this.run();
    } finally {
      await this.showStatus();
    }
  }

  private async run(): Promise<void> {
    const attached = await this.organisations.findAttached();
    const { mode, identity, unreadable } = await this.sync.snapshot();
    if (mode === "solo") {
      this.pokes.close();
      await this.detach(attached);
      return;
    }
    if (unreadable) return;
    if (identity === null) {
      this.logger.warn(
        "the server named no organisation or member id, so nothing is shared",
      );
      return;
    }
    const organisation =
      attached?.isFor(identity) === true && attached.stage !== "restamping"
        ? attached
        : await this.attach(attached, identity);
    await this.pulls.prune(organisation.orgId);
    if (organisation.stage === "uploading") {
      const finished = await this.upload(organisation, identity);
      if (!finished) {
        return;
      }
    }
    for (const phase of SYNC_UPLOAD_PHASES) {
      const drained = await this.drain(organisation, this.outboxes.of(phase));
      if (!drained) {
        return;
      }
    }
    if (this.closed) {
      return;
    }
    this.pokes.open(() => {
      void this.showStatus();
      void this.wake();
    });
    if (!this.pokes.behind(organisation.cursor)) {
      return;
    }
    const pulled = await this.pulls.pull({
      organisation,
      open: () => !this.closed,
      announced: (reached) => {
        this.pokes.announced(reached);
      },
      busy: this.busy.refused.bind(this.busy),
    });
    if (pulled) {
      this.pokes.pulled();
    }
  }

  private async upload(
    organisation: SyncOrganisationAggregate,
    identity: WriteIdentity,
  ): Promise<boolean> {
    const upload = organisation.upload;
    let position: SyncUploadPosition = {
      phase: upload?.phase ?? "tasks",
      after: upload?.after ?? null,
    };
    while (!this.closed) {
      const outbox = this.outboxes.of(position.phase);
      const page = await outbox.uploadPage({
        orgId: organisation.orgId,
        since: upload?.since ?? null,
        after: position.after,
        limit: PUSH_MUTATIONS_MAX,
      });
      if (page.length === 0) {
        const next = nextUploadPhase(position.phase);
        if (next === null) {
          await this.outboxes.restampAll(identity);
          organisation.uploadFinished(this.clock.now());
          await this.saved(organisation);
          return true;
        }
        position = { phase: next, after: null };
        continue;
      }
      const sent = await this.uploadPage(organisation, { outbox, rows: page });
      if (sent === null) {
        return false;
      }
      const last = sent.passed.at(-1);
      position = {
        phase: position.phase,
        after: last === undefined ? position.after : afterRow(last),
      };
      organisation.pageUploaded({
        position,
        lastMutationId: organisation.lastMutationId,
        sent: sentIn(position.phase, sent.counted),
        at: this.clock.now(),
      });
      await this.saved(organisation);
    }
    return false;
  }

  private async uploadPage(
    organisation: SyncOrganisationAggregate,
    { outbox, rows }: UploadPageInput,
  ): Promise<UploadedPage | null> {
    const { name } = outbox;
    const { kept, tooLarge } = this.bounded(organisation, { name, rows });
    if (tooLarge !== null) {
      this.tooLarge(name, tooLarge.id);
      return { passed: [tooLarge], counted: 0 };
    }
    const carried = await this.carried(organisation, { outbox, rows: kept });
    if (carried === null) {
      return null;
    }
    if (carried.rows.length > 0) {
      const pushed = await this.push(organisation, {
        name,
        rows: carried.rows,
      });
      if (pushed === null) {
        return null;
      }
      this.pushed(organisation, pushed);
      await outbox.drop(organisation.orgId, refusedIds(carried.rows, pushed));
    }
    return { passed: kept, counted: carried.rows.length + carried.refused };
  }

  private carried(
    { orgId, owner }: SyncOrganisationAggregate,
    { outbox, rows }: UploadPageInput,
  ): Promise<Carried | null> {
    return this.outboxes.carry({ orgId, owner }, { outbox, rows });
  }

  private async drain(
    organisation: SyncOrganisationAggregate,
    outbox: SyncOutbox,
  ): Promise<boolean> {
    while (!this.closed) {
      const entries = await outbox.outboxPage(
        organisation.orgId,
        PUSH_MUTATIONS_MAX,
      );
      if (entries.length === 0) {
        return true;
      }
      const { kept, tooLarge } = this.bounded(organisation, {
        name: outbox.name,
        rows: entries.map(({ args }) => args),
      });
      if (tooLarge !== null) {
        this.tooLarge(outbox.name, tooLarge.id);
        await outbox.drop(organisation.orgId, [tooLarge.id]);
        continue;
      }
      const sent = entries.slice(0, kept.length);
      const carried = await this.carried(organisation, { outbox, rows: kept });
      if (carried === null) {
        return false;
      }
      const { rows } = carried;
      const pushed =
        rows.length === 0
          ? null
          : await this.push(organisation, { name: outbox.name, rows });
      if (rows.length > 0 && pushed === null) {
        return false;
      }
      const refused = new Set(refusedIds(rows, pushed));
      await outbox.acknowledge(
        organisation.orgId,
        sent
          .filter(({ args }) => !refused.has(args.id))
          .map(({ args, revision }) => ({ id: args.id, revision })),
      );
      await outbox.drop(organisation.orgId, [...refused]);
      if (pushed !== null) {
        this.pushed(organisation, pushed);
      }
      await this.saved(organisation);
    }
    return false;
  }

  private bounded(
    organisation: SyncOrganisationAggregate,
    { name, rows }: Pick<PushInput, "name" | "rows">,
  ): SyncPushPage<SyncRow> {
    return this.pages.pageOf({
      clientId: organisation.clientId,
      firstId: organisation.lastMutationId + 1,
      name,
      rows,
    });
  }

  private tooLarge(name: SyncMutationName, id: string): void {
    this.logger.warn("a change is too large for the server and is dropped", {
      name,
      id,
    });
  }

  private pushed(
    organisation: SyncOrganisationAggregate,
    pushed: Pushed,
  ): void {
    const at = this.clock.now();
    organisation.pushed(pushed.lastMutationId, at);
    this.pokes.announced(pushed.reached);
    if (pushed.applied) {
      organisation.synced(at);
    }
  }

  private async push(
    organisation: SyncOrganisationAggregate,
    { name, rows, realign = true }: PushInput,
  ): Promise<Pushed | null> {
    const mutations: SyncMutation[] = rows.map((args, index) => ({
      id: organisation.lastMutationId + 1 + index,
      name,
      args,
    }));
    const answer = await this.sync.push({
      identity: { orgId: organisation.orgId, owner: organisation.owner },
      batch: { clientId: organisation.clientId, mutations },
    });
    if (answer.ok) {
      return this.answered(mutations, answer.value);
    }
    if (answer.failure === "out-of-order" && realign) {
      organisation.realign(answer.lastMutationId);
      await this.organisations.save(organisation);
      return this.push(organisation, { name, rows, realign: false });
    }
    if (answer.failure === "busy") {
      this.busy.refused(answer.retryAfterMs);
    }
    this.logger.info("the sync engine waits for the next trigger", {
      failure: answer.failure,
    });
    return null;
  }

  private answered(
    mutations: readonly SyncMutation[],
    value: SyncPushed,
  ): Pushed | null {
    const byId = new Map(value.results.map((result) => [result.id, result]));
    const outcomes: PushedMutation["outcome"][] = [];
    for (const { id } of mutations) {
      const result = byId.get(id) ?? null;
      if (result === null) {
        this.logger.warn(
          "the server did not answer every change, so the sync engine waits for the next trigger",
          { mutation: id },
        );
        return null;
      }
      if (result.code !== null) {
        this.logger.warn("the server refused a change", {
          mutation: id,
          code: result.code,
        });
      }
      outcomes.push(result.outcome);
    }
    return {
      lastMutationId: value.lastMutationId,
      outcomes,
      applied: value.results.some(({ outcome }) => outcome === "applied"),
      reached: value.reached,
    };
  }

  private async saved(organisation: SyncOrganisationAggregate): Promise<void> {
    await this.organisations.save(organisation);
    await this.showStatus();
  }

  private async showStatus(): Promise<void> {
    if (this.closed) {
      return;
    }
    await this.statuses.refresh().catch((error: unknown) => {
      this.logger.warn("the sync status could not be read", { err: error });
    });
  }

  private async detach(
    attached: SyncOrganisationAggregate | null,
  ): Promise<void> {
    if (attached === null) {
      return;
    }
    await this.outboxes.close();
    await this.preferences.detachOrganisation();
    attached.detach(this.clock.now());
    await this.saved(attached);
  }

  private async attach(
    attached: SyncOrganisationAggregate | null,
    identity: WriteIdentity,
  ): Promise<SyncOrganisationAggregate> {
    const at = this.clock.now();
    if (attached !== null && !attached.isFor(identity)) {
      this.pokes.close();
      attached.detach(at);
      await this.organisations.save(attached);
    }
    const known = await this.organisations.find(identity);
    const organisation =
      known ??
      SyncOrganisationAggregate.attach({
        ...identity,
        clientId: uuidV7(at),
        at,
      });
    organisation.reattach(at);
    await this.saved(organisation);
    await this.outboxes.open(identity.orgId);
    await this.preferences.attachOrganisation(identity);
    await this.outboxes.restampAll(identity);
    const total = await this.outboxes.totals({
      orgId: identity.orgId,
      since: organisation.upload?.since ?? null,
    });
    organisation.restamped(this.clock.now(), total);
    await this.saved(organisation);
    return organisation;
  }
}
