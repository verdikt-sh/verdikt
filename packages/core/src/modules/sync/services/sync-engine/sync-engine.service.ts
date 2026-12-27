import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import type { SyncOutbox, SyncRow } from "@repo/core/libs/sync/sync-outbox";
import { AutomationSavedEvent } from "@repo/core/modules/automation/automation.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CommentThreadSavedEvent } from "@repo/core/modules/comment/domain/comment-thread/comment-thread-saved.event";
import { LabelsSavedEvent } from "@repo/core/modules/label/label.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  PreferenceService,
  type WriteIdentity,
} from "@repo/core/modules/preference/preference.service";
import type { SyncMutationName } from "@repo/core/modules/server/adapters/server-api/server-api.port";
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
import { OrganisationReachedEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-reached.event";
import { SyncOrganisationAttachedEvent } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation-attached.event";
import { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import {
  afterRow,
  nextUploadPhase,
  sentIn,
  SYNC_UPLOAD_PHASES,
  type SyncUploadPosition,
} from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import {
  refusedIds,
  type PushInput,
  type Pushed,
  type UploadedPage,
  type UploadPageInput,
} from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncPullService } from "@repo/core/modules/sync/services/sync-pull/sync-pull.service";
import { SyncPushService } from "@repo/core/modules/sync/services/sync-push/sync-push.service";
import { SyncRefusalService } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.service";
import { SyncRunnersService } from "@repo/core/modules/sync/services/sync-runners/sync-runners.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { TaskActivitySavedEvent } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";

const PULLED_AGAIN_ONCE_REFUSED: ReadonlySet<SyncMutationName> = new Set([
  "task.label",
  "labelName.save",
]);

type SyncTrigger =
  | ServerStateChangedEvent
  | ServerCheckedEvent
  | TaskSavedEvent
  | CommentThreadSavedEvent
  | DocumentSavedEvent
  | TaskActivitySavedEvent
  | AutomationSavedEvent
  | LabelsSavedEvent;

@EventsHandler(
  ServerStateChangedEvent,
  ServerCheckedEvent,
  TaskSavedEvent,
  CommentThreadSavedEvent,
  DocumentSavedEvent,
  TaskActivitySavedEvent,
  AutomationSavedEvent,
  LabelsSavedEvent,
)
@Injectable()
export class SyncEngineService
  implements
    IEventHandler<SyncTrigger>,
    OnApplicationBootstrap,
    BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;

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
    private readonly runners: SyncRunnersService,
    private readonly leaves: SyncLeaveService,
    private readonly pushes: SyncPushService,
    private readonly refusals: SyncRefusalService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public onApplicationBootstrap(): void {
    this.runners.serve((orgId) => this.runAndShow(orgId));
    void this.leaves.resume().then(() => this.wake(null));
  }

  public async beforeApplicationShutdown(): Promise<void> {
    await this.runners.close();
    this.pokes.closeAll();
  }

  public handle(event: SyncTrigger): Promise<void> {
    if (event instanceof ServerStateChangedEvent && !event.connected) {
      return this.leave(event.orgId);
    }
    return this.wake("orgId" in event ? event.orgId : null);
  }

  public async wake(orgId: string | null): Promise<void> {
    if (this.runners.isClosed) {
      return;
    }
    await this.leaves.resumeHeld();
    if (orgId !== null) {
      await this.runners.wake(orgId);
      return;
    }
    try {
      const organisations = await this.sync.organisations();
      const attached = await this.organisations.findAttached();
      await Promise.all([
        ...attached
          .filter(({ orgId: kept }) => !organisations.includes(kept))
          .map(({ orgId: gone }) => this.leave(gone)),
        ...organisations.map((connected) => this.runners.wake(connected)),
      ]);
    } catch (error) {
      this.logger.warn("the sync engine could not run", { err: error });
    }
  }

  private async leave(orgId: string): Promise<void> {
    if (await this.sync.unreadable()) return;
    await this.runners.remove(orgId);
    this.pokes.close(orgId);
    if ((await this.sync.organisations()).includes(orgId)) {
      await this.runners.wake(orgId);
      return;
    }
    await this.detach(orgId);
    await this.showStatus();
  }

  private async runAndShow(orgId: string): Promise<void> {
    if (this.runners.isClosed) {
      return;
    }
    try {
      await this.showStatus();
      await this.run(orgId);
    } finally {
      await this.showStatus();
      await this.refusals.runEnded(orgId);
    }
  }

  private async run(orgId: string): Promise<void> {
    if (!(await this.sync.organisations()).includes(orgId)) {
      this.pokes.close(orgId);
      await this.detach(orgId);
      return;
    }
    const identity = await this.sync.memberIdentity(orgId);
    if (identity === null) {
      this.logger.warn(
        "the server named no organisation or member id, so nothing is shared",
      );
      return;
    }
    await this.outboxes.follow(orgId, await this.sync.documentSettings(orgId));
    const attached = await this.organisations.findAttachedTo(orgId);
    const organisation =
      attached?.isFor(identity) === true && attached.stage !== "restamping"
        ? attached
        : await this.attach(attached, identity);
    await this.pulls.prune(organisation.orgId);
    if (organisation.stage === "uploading") {
      const finished = await this.upload(organisation);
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
    if (this.runners.isClosed) {
      return;
    }
    this.pokes.open(orgId, () => {
      void this.showStatus();
      void this.wake(orgId);
    });
    if (!this.pokes.behind(orgId, organisation.cursor)) {
      this.reached(organisation);
      return;
    }
    const pulled = await this.pulls.pull({
      organisation,
      open: () => !this.runners.isClosed,
      announced: (reached) => {
        this.pokes.announced(orgId, reached);
      },
      busy: (retryAfterMs) => {
        this.runners.refused(orgId, retryAfterMs);
      },
    });
    if (pulled) {
      this.pokes.pulled(orgId);
      this.reached(organisation);
    }
  }

  private reached({ orgId, cursor }: SyncOrganisationAggregate): void {
    this.events.publish(new OrganisationReachedEvent(orgId, cursor));
  }

  private async upload(
    organisation: SyncOrganisationAggregate,
  ): Promise<boolean> {
    const upload = organisation.upload;
    let position: SyncUploadPosition = {
      phase: upload?.phase ?? "tasks",
      after: upload?.after ?? null,
    };
    while (!this.runners.isClosed) {
      const outbox = this.outboxes.of(position.phase);
      const page = await outbox.uploadPage({
        ...organisation.writer,
        since: organisation.uploadSince,
        after: position.after,
        limit: PUSH_MUTATIONS_MAX,
      });
      if (page.length === 0) {
        const next = nextUploadPhase(position.phase);
        if (next === null) {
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
    const carried = await this.outboxes.carry(organisation, {
      outbox,
      rows: kept,
    });
    if (carried === null) {
      return null;
    }
    if (carried.rows.length > 0) {
      const pushed = await this.pushes.push(organisation, {
        name,
        rows: carried.rows,
      });
      if (pushed === null) {
        return null;
      }
      this.pushed(organisation, pushed);
      await outbox.drop(organisation.writer, refusedIds(carried.rows, pushed));
    }
    return { passed: kept, counted: carried.rows.length + carried.refused };
  }

  private async drain(
    organisation: SyncOrganisationAggregate,
    outbox: SyncOutbox,
  ): Promise<boolean> {
    const { writer } = organisation;
    while (!this.runners.isClosed) {
      const entries = await outbox.outboxPage(writer, PUSH_MUTATIONS_MAX);
      if (entries.length === 0) {
        return true;
      }
      const { kept, tooLarge } = this.bounded(organisation, {
        name: outbox.name,
        rows: entries.map(({ args }) => args),
      });
      if (tooLarge !== null) {
        this.tooLarge(outbox.name, tooLarge.id);
        await outbox.acknowledge(
          writer,
          entries
            .slice(0, 1)
            .map(({ args, revision }) => ({ id: args.id, revision })),
        );
        continue;
      }
      const sent = entries
        .slice(0, kept.length)
        .map(({ args, revision }) => ({ id: args.id, revision }));
      const carried = await this.outboxes.carry(organisation, {
        outbox,
        rows: kept,
      });
      if (carried === null) {
        return false;
      }
      const { rows } = carried;
      const pushed =
        rows.length === 0
          ? null
          : await this.pushes.push(organisation, { name: outbox.name, rows });
      if (rows.length > 0 && pushed === null) {
        return false;
      }
      const refused = new Set(refusedIds(rows, pushed));
      await outbox.acknowledge(
        writer,
        sent.filter(({ id }) => !refused.has(id)),
      );
      await this.outboxes.refused(writer, {
        outbox,
        sent: sent.filter(({ id }) => refused.has(id)),
      });
      if (refused.size > 0 && PULLED_AGAIN_ONCE_REFUSED.has(outbox.name)) {
        organisation.replay(this.clock.now());
      }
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
    this.pokes.announced(organisation.orgId, pushed.reached);
    if (pushed.applied) {
      organisation.synced(at);
    }
  }

  private async saved(organisation: SyncOrganisationAggregate): Promise<void> {
    await this.organisations.save(organisation);
    await this.showStatus();
  }

  private async showStatus(): Promise<void> {
    if (this.runners.isClosed) {
      return;
    }
    await this.statuses.refresh().catch((error: unknown) => {
      this.logger.warn("the sync status could not be read", { err: error });
    });
  }

  private async detach(orgId: string): Promise<void> {
    const attached = await this.organisations.findAttachedTo(orgId);
    if (attached === null) {
      return;
    }
    const at = this.clock.now();
    attached.detaching(at);
    await this.organisations.save(attached);
    await this.outboxes.close(orgId);
    await this.preferences.detachOrganisation(orgId);
    attached.detach(at);
    await this.organisations.save(attached);
    await this.showStatus();
  }

  private async attach(
    attached: SyncOrganisationAggregate | null,
    identity: WriteIdentity,
  ): Promise<SyncOrganisationAggregate> {
    const at = this.clock.now();
    if (attached !== null && !attached.isFor(identity)) {
      this.pokes.close(identity.orgId);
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
    const total = await this.outboxes.totals({
      ...organisation.writer,
      since: organisation.uploadSince,
    });
    organisation.restamped(this.clock.now(), total);
    await this.saved(organisation);
    this.events.publish(new SyncOrganisationAttachedEvent());
    return organisation;
  }
}
