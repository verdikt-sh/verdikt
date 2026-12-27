import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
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
import type { FrictionMember } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";
import { FrictionBatchDomainService } from "@repo/core/modules/friction/domain/services/friction-batch/friction-batch.domain-service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { FrictionUpload } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import {
  ServerAppTooOldException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  FrictionReportedEvent,
  type ReportedFriction,
} from "@repo/core/modules/session/domain/session/friction-reported.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { FRICTION_SENTENCE_LONGEST } from "@repo/server-contract/frictions.contract";
import { FRICTIONS_FEATURE } from "@repo/server-contract/protocol";

const SHUTDOWN_WAIT_MS = 5000;

const SERVER_WIDE = [
  ServerUnreachableException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerAppTooOldException,
  ServerTooOldException,
];

type FrictionEvent =
  | FrictionReportedEvent
  | ServerStateChangedEvent
  | ServerCheckedEvent;

@EventsHandler(
  FrictionReportedEvent,
  ServerStateChangedEvent,
  ServerCheckedEvent,
)
@Injectable()
export class FrictionService implements IEventHandler<FrictionEvent> {
  private readonly logger: LoggerPort;
  private readonly rounds = new CoalescedRun(() => this.send());
  private closed = false;
  private latest: Promise<void> = Promise.resolve();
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
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "friction" });
  }

  public async handle(event: FrictionEvent): Promise<void> {
    if (event instanceof FrictionReportedEvent) {
      await this.keep(event.friction);
    }
    return this.upload();
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    const { promise: late, resolve } = Promise.withResolvers<void>();
    const timer = setTimeout(resolve, SHUTDOWN_WAIT_MS);
    try {
      await Promise.race([this.latest, late]);
    } finally {
      clearTimeout(timer);
    }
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

  private upload(): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }
    this.latest = this.rounds.run().catch((error: unknown) => {
      this.logger.error("a round of friction uploads failed", { err: error });
    });
    return this.latest;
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
    while (await this.mayUpload(member.orgId)) {
      const page = await this.log.readFrom(upload.offset, this.batches.size);
      this.logUnreadable(page);
      const uploads = this.uploadsOf(
        this.batches.batchOf(this.readable(page), member),
      );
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
      const sent = await this.server.putFrictions({ orgId, frictions: batch });
      if (sent === "invalid") {
        this.logger.warn(
          "the server refused a batch of frictions, which waits for the next round",
          { ids: batch.map(({ id }) => id) },
        );
        return false;
      }
      return true;
    } catch (error) {
      if (!SERVER_WIDE.some((exception) => error instanceof exception)) {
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
      !this.closed &&
      (await this.server.connection(orgId))?.link === "reachable" &&
      this.server.offers(orgId, FRICTIONS_FEATURE)
    );
  }

  private async memberOf(orgId: string): Promise<FrictionMember | null> {
    const membership = await this.server.membership(orgId);
    return membership === null
      ? null
      : { orgId: membership.organisationId, owner: membership.memberId };
  }
}
