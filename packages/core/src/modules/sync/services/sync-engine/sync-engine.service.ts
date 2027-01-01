import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { AutomationSavedEvent } from "@repo/core/modules/automation/automation.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CommentThreadSavedEvent } from "@repo/core/modules/comment/domain/comment-thread/comment-thread-saved.event";
import { SendingChangedEvent } from "@repo/core/modules/device-storage/domain/sending-state/sending-changed.event";
import { LabelsSavedEvent } from "@repo/core/modules/label/label.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  PreferenceService,
  type WriteIdentity,
} from "@repo/core/modules/preference/preference.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { DocumentSavedEvent } from "@repo/core/modules/shareable-document/domain/document/document-saved.event";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { OrganisationReachedEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-reached.event";
import { SyncOrganisationAttachedEvent } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation-attached.event";
import { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import { RESTED_AFTER_MS } from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";
import {
  isStopped,
  type SyncPass,
  type SyncRun,
} from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncPullService } from "@repo/core/modules/sync/services/sync-pull/sync-pull.service";
import { SyncReceiveService } from "@repo/core/modules/sync/services/sync-receive/sync-receive.service";
import { SyncRefusalService } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.service";
import { SyncResendService } from "@repo/core/modules/sync/services/sync-resend/sync-resend.service";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncRollbackService } from "@repo/core/modules/sync/services/sync-rollback/sync-rollback.service";
import { SyncRunnersService } from "@repo/core/modules/sync/services/sync-runners/sync-runners.service";
import { SyncSendService } from "@repo/core/modules/sync/services/sync-send/sync-send.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";
import { TaskActivitySavedEvent } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";

type SyncTrigger =
  | ServerStateChangedEvent
  | ServerCheckedEvent
  | TaskSavedEvent
  | CommentThreadSavedEvent
  | DocumentSavedEvent
  | TaskActivitySavedEvent
  | AutomationSavedEvent
  | LabelsSavedEvent
  | SendingChangedEvent;

@EventsHandler(
  ServerStateChangedEvent,
  ServerCheckedEvent,
  TaskSavedEvent,
  CommentThreadSavedEvent,
  DocumentSavedEvent,
  TaskActivitySavedEvent,
  AutomationSavedEvent,
  LabelsSavedEvent,
  SendingChangedEvent,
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
    private readonly pokes: SyncPokeService,
    private readonly pulls: SyncPullService,
    private readonly runners: SyncRunnersService,
    private readonly leaves: SyncLeaveService,
    private readonly sends: SyncSendService,
    private readonly receives: SyncReceiveService,
    private readonly retries: SyncRetryService,
    private readonly unsent: SyncUnsentService,
    private readonly refusals: SyncRefusalService,
    private readonly rollbacks: SyncRollbackService,
    private readonly resends: SyncResendService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public onApplicationBootstrap(): void {
    this.runners.serve((run) => this.runAndShow(run));
    void this.launch();
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.retries.stopAll();
    await this.runners.close();
    this.retries.stopAll();
    this.pokes.closeAll();
  }

  public handle(event: SyncTrigger): Promise<void> {
    if (event instanceof ServerStateChangedEvent && !event.connected) {
      return this.leave(event.orgId);
    }
    return event instanceof ServerCheckedEvent
      ? this.checked(event.orgId)
      : this.trigger("orgId" in event ? event.orgId : null);
  }

  public async wake(orgId: string | null): Promise<void> {
    if (this.runners.isClosed) {
      return;
    }
    try {
      const woken = (await this.organisations.findAttached())
        .map(({ orgId: held }) => held)
        .filter((held) => orgId === null || held === orgId);
      for (const held of woken) this.retries.reset(held);
      await this.unsent.retrySoon(woken);
    } catch (error) {
      this.logger.warn("the unsent writes could not be tried again", {
        err: error,
      });
    }
    await this.trigger(orgId);
  }

  private async launch(): Promise<void> {
    await this.leaves.resume();
    await this.unsent.launched().catch((error: unknown) => {
      this.logger.warn("the unsent writes could not be tried again", {
        err: error,
      });
    });
    await this.trigger(null);
  }

  private async checked(orgId: string): Promise<void> {
    if (await this.sync.reachable(orgId)) {
      this.retries.releasePulls(orgId);
      this.retries.releaseRested(orgId, RESTED_AFTER_MS.checked);
      await this.tryRested(orgId);
    }
    await this.trigger(orgId);
  }

  private async tryRested(orgId: string): Promise<void> {
    try {
      const attached = await this.organisations.findAttachedTo(orgId);
      if (attached !== null) {
        await this.unsent.serverSaves(attached.writer, RESTED_AFTER_MS.checked);
      }
    } catch (error) {
      this.logger.warn("the unsent writes could not be tried again", {
        err: error,
      });
    }
  }

  private async trigger(orgId: string | null): Promise<void> {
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
    this.closeLink(orgId);
    if ((await this.sync.organisations()).includes(orgId)) {
      await this.runners.wake(orgId);
      return;
    }
    await this.detach(orgId);
    await this.statuses.show();
  }

  private closeLink(orgId: string): void {
    this.pokes.close(orgId);
    this.retries.stop(orgId);
  }

  private async runAndShow(run: SyncRun): Promise<void> {
    this.retries.disarm(run.orgId);
    try {
      await this.statuses.show();
      const organisation = await this.run(run);
      this.retries.passEnded(run.orgId);
      if (organisation !== null) {
        await this.arm(run, organisation);
      }
    } catch (error) {
      this.retries.passBroke(run.orgId);
      await this.arm(run, null);
      throw error;
    } finally {
      await this.statuses.show();
      await this.refusals.runEnded(run.orgId);
      await this.refusalsTold(run.orgId);
    }
  }

  private async refusalsTold(orgId: string): Promise<void> {
    try {
      await this.unsent.refusalsTold(orgId);
    } catch (error) {
      this.logger.warn("the refused writes could not be told", {
        orgId,
        err: error,
      });
    }
  }

  private async arm(
    { orgId, signal }: SyncRun,
    organisation: SyncOrganisationAggregate | null,
  ): Promise<void> {
    if (
      signal.aborted ||
      (organisation !== null && this.pokes.reconnecting(orgId))
    ) {
      return;
    }
    this.retries.arm(orgId, {
      unsentAt:
        organisation === null || this.retries.inTrouble(orgId)
          ? null
          : await this.unsent.nextAttemptAt(organisation.writer),
      resendAt: organisation?.resends.owedAt ?? null,
      wake: () => {
        void this.runners.wake(orgId);
      },
    });
  }

  private async run(run: SyncRun): Promise<SyncOrganisationAggregate | null> {
    const { orgId } = run;
    if (!(await this.sync.organisations()).includes(orgId)) {
      this.closeLink(orgId);
      await this.detach(orgId);
      return null;
    }
    const identity = await this.sync.memberIdentity(orgId);
    if (identity === null) {
      this.logger.warn(
        "the server named no organisation or member id, so nothing is shared",
      );
      return null;
    }
    await this.outboxes.follow(orgId, await this.sync.documentSettings(orgId));
    const attached = await this.organisations.findAttachedTo(orgId);
    const organisation =
      attached?.isFor(identity) === true && attached.stage !== "restamping"
        ? attached
        : await this.attach(attached, identity);
    await this.pulls.prune(organisation.orgId);
    await this.rollbacks.startOwed(organisation);
    do {
      const pass = this.passOf(run, organisation);
      await this.resends.queue(pass);
      await this.exchange(pass);
    } while (organisation.mustQueue && !isStopped(run.signal));
    return organisation;
  }

  private passOf(
    run: SyncRun,
    organisation: SyncOrganisationAggregate,
  ): SyncPass {
    const cut = new AbortController();
    return {
      ...run,
      organisation,
      signal: AbortSignal.any([run.signal, cut.signal]),
      cut: () => {
        cut.abort();
        run.nudge.ring();
      },
    };
  }

  private async exchange(pass: SyncPass): Promise<void> {
    const open = (): void => {
      if (!this.runners.isClosed) {
        this.open(pass.orgId);
      }
    };
    if (!(await this.receives.answers(pass))) {
      open();
      return;
    }
    if (!(await this.readFirst(pass, open))) {
      return;
    }
    const sends = this.sendAlong(pass);
    const lanes = await Promise.allSettled([
      sends,
      this.receives.receive(pass, { sends, open }),
    ]);
    const failed = lanes.find((lane) => lane.status === "rejected");
    if (failed !== undefined) {
      throw failed.reason;
    }
    this.tellReached(pass);
  }

  private tellReached({ orgId, organisation, signal }: SyncPass): void {
    if (!signal.aborted && !this.pokes.behind(orgId, organisation.cursor)) {
      this.events.publish(
        new OrganisationReachedEvent(
          orgId,
          organisation.cursor,
          organisation.resends.startedAt,
        ),
      );
    }
  }

  private async readFirst(pass: SyncPass, open: () => void): Promise<boolean> {
    const { organisation, signal } = pass;
    if (organisation.readsFirst) {
      await this.receives.receive(pass, { sends: Promise.resolve(), open });
    }
    return !organisation.readsFirst && !isStopped(signal);
  }

  private async sendAlong(pass: SyncPass): Promise<void> {
    let heard = pass.nudge.count;
    await this.sends.send(pass);
    let pulling = this.receives.inFlight(pass);
    while (pulling !== null && !pass.signal.aborted) {
      await Promise.race([pulling, pass.nudge.after(heard)]);
      if (pass.nudge.count > heard) {
        heard = pass.nudge.count;
        await this.sends.send(pass);
      }
      pulling = this.receives.inFlight(pass);
    }
  }

  private open(orgId: string): void {
    this.pokes.open(orgId, (firstHeard) => {
      if (firstHeard) {
        this.retries.release(orgId);
      }
      void this.statuses.show();
      void this.trigger(orgId);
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
    await this.statuses.show();
  }

  private async attach(
    attached: SyncOrganisationAggregate | null,
    identity: WriteIdentity,
  ): Promise<SyncOrganisationAggregate> {
    const at = this.clock.now();
    if (attached !== null && !attached.isFor(identity)) {
      this.closeLink(identity.orgId);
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
    await this.organisations.save(organisation);
    await this.statuses.show();
    await this.outboxes.open(identity.orgId);
    await this.preferences.attachOrganisation(identity);
    const total = await this.outboxes.totals({
      ...organisation.writer,
      since: organisation.uploadSince,
    });
    organisation.restamped(this.clock.now(), total);
    await this.organisations.save(organisation);
    await this.statuses.show();
    this.events.publish(new SyncOrganisationAttachedEvent());
    return organisation;
  }
}
