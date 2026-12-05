import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FRICTION_LOG_PORT,
  type FrictionLogPage,
  type FrictionLogPort,
} from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import {
  FRICTION_UPLOAD_REPOSITORY,
  type FrictionUploadRepositoryPort,
} from "@repo/core/modules/friction/database/friction-upload/friction-upload.repository.port";
import { FrictionUploadAggregate } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.aggregate";
import type { FrictionMember } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";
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

  public constructor(
    @Inject(FRICTION_LOG_PORT) private readonly log: FrictionLogPort,
    @Inject(FRICTION_UPLOAD_REPOSITORY)
    private readonly uploads: FrictionUploadRepositoryPort,
    private readonly batches: FrictionBatchDomainService,
    private readonly tasks: TaskService,
    private readonly server: ServerService,
    private readonly clock: ClockService,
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
      await this.log.append({
        ...friction,
        ...origin,
        id: uuidV7(friction.reportedAt),
      });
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
    const member = await this.memberOf();
    if (member === null) {
      return;
    }
    const upload =
      (await this.uploads.findOfMember(member)) ??
      FrictionUploadAggregate.start({
        id: uuidV7(this.clock.now()),
        member,
        at: this.clock.now(),
      });
    while (this.mayUpload()) {
      const page = await this.log.readFrom(upload.offset, this.batches.size);
      if (page.entries.length === 0) {
        return;
      }
      this.logUnreadable(page);
      const { uploads, unsendable } = this.batches.batchOf(page, member);
      this.logUnsendable(unsendable);
      if (uploads.length > 0 && !(await this.putAs(member, uploads))) {
        return;
      }
      upload.advanceTo(page.end, this.clock.now());
      await this.uploads.save(upload);
    }
  }

  private async putAs(
    { orgId, owner }: FrictionMember,
    batch: FrictionUpload[],
  ): Promise<boolean> {
    const current = await this.memberOf();
    if (current?.orgId !== orgId || current.owner !== owner) {
      this.logger.info("the member changed, so the round of frictions stops");
      return false;
    }
    try {
      const sent = await this.server.putFrictions(batch);
      if (sent === "invalid") {
        this.logger.warn(
          "the server refused a batch of frictions, which was skipped",
          { ids: batch.map(({ id }) => id) },
        );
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

  private logUnsendable(ids: string[]): void {
    for (const id of ids) {
      this.logger.warn("a friction the server would refuse was skipped", {
        id,
      });
    }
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

  private mayUpload(): boolean {
    return (
      !this.closed &&
      this.server.link() === "reachable" &&
      this.server.offers(FRICTIONS_FEATURE)
    );
  }

  private async memberOf(): Promise<FrictionMember | null> {
    const membership = await this.server.membership();
    return membership === null
      ? null
      : { orgId: membership.organisationId, owner: membership.memberId };
  }
}
