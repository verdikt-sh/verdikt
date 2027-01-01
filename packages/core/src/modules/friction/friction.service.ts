import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClosableRun } from "@repo/core/libs/async/closable-run";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { SendingChangedEvent } from "@repo/core/modules/device-storage/domain/sending-state/sending-changed.event";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FRICTION_LOG_PORT,
  type FrictionLogPage,
  type FrictionLogPort,
} from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import { FrictionReportMapper } from "@repo/core/modules/friction/adapters/friction-report/friction-report.mapper";
import {
  FRICTION_UPLOAD_REPOSITORY,
  type FrictionUploadRepositoryPort,
} from "@repo/core/modules/friction/database/friction-upload/friction-upload.repository.port";
import { FrictionUploadAggregate } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.aggregate";
import { FRICTIONS_REFUSALS } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.catalog";
import type { FrictionMember } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";
import { FrictionBatchDomainService } from "@repo/core/modules/friction/domain/services/friction-batch/friction-batch.domain-service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { FrictionUpload } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { isServerWide } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  FrictionReportedEvent,
  type ReportedFriction,
} from "@repo/core/modules/session/domain/session/friction-reported.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { FRICTION_SENTENCE_LONGEST } from "@repo/server-contract/frictions.contract";
import { FRICTIONS_FEATURE } from "@repo/server-contract/protocol";

const SHUTDOWN_WAIT_MS = 5000;

type FrictionEvent =
  | FrictionReportedEvent
  | SendingChangedEvent
  | ServerStateChangedEvent
  | ServerCheckedEvent;

@EventsHandler(
  FrictionReportedEvent,
  SendingChangedEvent,
  ServerStateChangedEvent,
  ServerCheckedEvent,
)
@Injectable()
export class FrictionService
  implements IEventHandler<FrictionEvent>, OnModuleInit
{
  private readonly logger: LoggerPort;
  private readonly rounds = new ClosableRun({
    work: () => this.send(),
    onFailure: (error) => {
      this.logger.error("a round of friction uploads failed", { err: error });
    },
  });
  private newerAt: number | null = null;

  public constructor(
    @Inject(FRICTION_LOG_PORT) private readonly log: FrictionLogPort,
    @Inject(FRICTION_UPLOAD_REPOSITORY)
    private readonly uploads: FrictionUploadRepositoryPort,
    private readonly batches: FrictionBatchDomainService,
    private readonly reports: FrictionReportMapper,
    private readonly tasks: TaskService,
    private readonly server: ServerService,
    private readonly clock: ClockService,
    private readonly secrets: FlowSecretService,
    private readonly storage: DeviceStorageService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "friction" });
  }

  public onModuleInit(): void {
    this.storage.holdWith({
      kind: "frictions",
      held: async (orgId) => ({
        count: await this.waiting(orgId),
        bytes: null,
      }),
    });
  }

  public async handle(event: FrictionEvent): Promise<void> {
    if (event instanceof FrictionReportedEvent) {
      await this.keep(event.friction);
    }
    return this.rounds.run();
  }

  public async beforeApplicationShutdown(): Promise<void> {
    await this.rounds.close(SHUTDOWN_WAIT_MS);
  }

  private async keep(friction: ReportedFriction): Promise<void> {
    try {
      const origin = await this.tasks.originOf(friction.taskId);
      if (origin === null) {
        this.logger.warn("the friction of an unknown task was not kept", {
          taskId: friction.taskId,
          sessionId: friction.sessionId,
        });
        return;
      }
      const kept = await this.log.append({
        ...friction,
        ...origin,
        sentence: this.secrets
          .maskText(friction.sentence)
          .slice(0, FRICTION_SENTENCE_LONGEST),
        id: uuidV7(friction.reportedAt),
      });
      if (kept === "full") {
        this.logger.warn(
          "the friction log is full, so a friction was not kept",
          {
            taskId: friction.taskId,
            sessionId: friction.sessionId,
          },
        );
      }
    } catch (error) {
      this.logger.error("a friction could not be kept", {
        taskId: friction.taskId,
        sessionId: friction.sessionId,
        err: error,
      });
    }
  }

  private async send(): Promise<void> {
    for (const { orgId } of await this.server.connections()) {
      const member = await this.memberOf(orgId);
      if (member !== null && (await this.mayUpload(orgId))) {
        await this.sendAs(member);
      }
    }
  }

  private async sendAs(member: FrictionMember): Promise<void> {
    const upload =
      (await this.uploads.findOfMember(member)) ??
      FrictionUploadAggregate.start({
        id: uuidV7(this.clock.now()),
        member,
        at: this.clock.now(),
      });
    await this.sendPastAgain(upload);
    while (await this.mayUpload(member.orgId)) {
      const page = await this.log.readFrom(upload.offset, this.batches.size);
      this.logUnreadable(page);
      const uploads = this.uploadsOf(await this.batchOf(page, member));
      if (uploads.length > 0 && !(await this.putAs(member, uploads))) {
        return;
      }
      if (page.end > upload.offset) {
        upload.advanceTo(page.end, this.clock.now());
        await this.uploads.save(upload);
      }
      if (page.newer) {
        this.logNewer(page.end);
        return;
      }
      if (page.entries.length === 0) {
        return;
      }
    }
  }

  private async sendPastAgain(upload: FrictionUploadAggregate): Promise<void> {
    const { orgId } = upload;
    const asked = await this.storage.pastOwed(orgId, "frictions");
    if (asked === null) {
      return;
    }
    if (upload.offset > 0) {
      upload.startOver(this.clock.now());
      await this.uploads.save(upload);
    }
    await this.storage.pastSent({ orgId, kind: "frictions", asked });
  }

  private async waiting(orgId: string): Promise<number> {
    const member = await this.memberOf(orgId);
    if (member === null) {
      return 0;
    }
    let offset = (await this.uploads.findOfMember(member))?.offset ?? 0;
    let count = 0;
    for (;;) {
      const page = await this.log.readFrom(offset, this.batches.size);
      count += (await this.batchOf(page, member)).length;
      if (page.newer || page.entries.length === 0) {
        return count;
      }
      offset = page.end;
    }
  }

  private async batchOf(
    page: FrictionLogPage,
    member: FrictionMember,
  ): Promise<Friction[]> {
    const frictions = this.readable(page);
    return this.batches.batchOf({
      frictions,
      member,
      taskOrgIds: await this.tasks.lastOrgIdsOf(
        frictions.map(({ taskId }) => taskId),
      ),
    });
  }

  private async putAs(
    { orgId, owner }: FrictionMember,
    batch: FrictionUpload[],
  ): Promise<boolean> {
    const current = await this.memberOf(orgId);
    if (current?.orgId !== orgId || current.owner !== owner) {
      this.logger.info("the member changed, so the round of frictions stops");
      return false;
    }
    try {
      const sent = await this.server.callFrictions({
        orgId,
        send: (frictions, session) => frictions.report(session, batch),
        refusals: FRICTIONS_REFUSALS,
      });
      if (sent === "invalid") {
        this.logger.warn(
          "the server refused a batch of frictions, which waits for the next round",
          { ids: batch.map(({ id }) => id) },
        );
        return false;
      }
      return true;
    } catch (error) {
      if (!isServerWide(error)) {
        throw error;
      }
      this.logger.info("frictions wait for the server", { err: error });
      return false;
    }
  }

  private uploadsOf(frictions: readonly Friction[]): FrictionUpload[] {
    return frictions.flatMap((friction) => {
      const upload = this.reports.toUpload(friction);
      if (upload === null) {
        this.logger.warn("a friction the server would refuse was skipped", {
          id: friction.id,
        });
        return [];
      }
      return [upload];
    });
  }

  private logNewer(offset: number): void {
    if (this.newerAt === offset) {
      return;
    }
    this.newerAt = offset;
    this.logger.warn(
      "a line a newer Verdikt wrote waits in the friction log for it",
      { offset },
    );
  }

  private readable({ entries }: FrictionLogPage): Friction[] {
    return entries.flatMap(({ friction }) =>
      friction === null ? [] : [friction],
    );
  }

  private logUnreadable({ entries }: FrictionLogPage): void {
    for (const { friction, end } of entries) {
      if (friction === null) {
        this.logger.warn("an unreadable line of the friction log was skipped", {
          end,
        });
      }
    }
  }

  private async mayUpload(orgId: string): Promise<boolean> {
    return (
      !this.rounds.isClosed &&
      (await this.server.connection(orgId))?.link === "reachable" &&
      this.server.offers(orgId, FRICTIONS_FEATURE) &&
      (await this.storage.takes(orgId, "frictions"))
    );
  }

  private async memberOf(orgId: string): Promise<FrictionMember | null> {
    const membership = await this.server.membership(orgId);
    return membership === null
      ? null
      : { orgId: membership.organisationId, owner: membership.memberId };
  }
}
