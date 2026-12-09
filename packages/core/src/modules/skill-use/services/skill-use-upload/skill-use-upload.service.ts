import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { VersionedJsonFromNewerVersionException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import {
  ServerAppTooOldException,
  ServerSessionEndedException,
  ServerSkillUsesRefusedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  SKILL_USE_FILE_PORT,
  type SkillUseFileLine,
  type SkillUseFilePort,
} from "@repo/core/modules/skill-use/adapters/skill-use-file/skill-use-file.port";
import {
  SKILL_USE_UPLOAD_REPOSITORY,
  type SkillUseUploadRepositoryPort,
} from "@repo/core/modules/skill-use/database/skill-use-upload/skill-use-upload.repository.port";
import { SkillUseLineDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-line/skill-use-line.domain-service";
import { SkillUseSharingDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-sharing/skill-use-sharing.domain-service";
import { SkillUseUploadAggregate } from "@repo/core/modules/skill-use/domain/skill-use-upload/skill-use-upload.aggregate";
import { SkillUseRecordedEvent } from "@repo/core/modules/skill-use/domain/skill-use/skill-use-recorded.event";
import type {
  SharedSkillUse,
  SkillUse,
} from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { SyncOrganisationAttachedEvent } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation-attached.event";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { SKILL_USES_FEATURE } from "@repo/server-contract/protocol";
import { SKILL_USES_LARGEST_BATCH } from "@repo/server-contract/shared-skill-use";

const SERVER_WIDE = [
  ServerUnreachableException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerAppTooOldException,
  ServerTooOldException,
];

interface Batch {
  uses: SharedSkillUse[];
  end: number;
  newer: boolean;
}

type UploadEvent =
  | SkillUseRecordedEvent
  | ServerStateChangedEvent
  | ServerCheckedEvent
  | SyncOrganisationAttachedEvent;

@EventsHandler(
  SkillUseRecordedEvent,
  ServerStateChangedEvent,
  ServerCheckedEvent,
  SyncOrganisationAttachedEvent,
)
@Injectable()
export class SkillUseUploadService implements IEventHandler<UploadEvent> {
  private readonly logger: LoggerPort;
  private readonly rounds = new CoalescedRun(() => this.drain());
  private closed = false;

  public constructor(
    @Inject(SKILL_USE_UPLOAD_REPOSITORY)
    private readonly uploads: SkillUseUploadRepositoryPort,
    @Inject(SKILL_USE_FILE_PORT) private readonly file: SkillUseFilePort,
    private readonly lines: SkillUseLineDomainService,
    private readonly sharing: SkillUseSharingDomainService,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
    private readonly sync: SyncService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "skill-use-upload" });
  }

  public handle(_event: UploadEvent): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }
    return this.rounds.run().catch((error: unknown) => {
      this.logger.error("a round of skill use uploads failed", { err: error });
    });
  }

  public beforeApplicationShutdown(): void {
    this.closed = true;
  }

  private async drain(): Promise<void> {
    for (const { orgId, link } of await this.server.connections()) {
      if (
        link === "reachable" &&
        this.mayUpload(orgId) &&
        (await this.sync.isAttached(orgId))
      ) {
        await this.drainFor(orgId);
      }
    }
  }

  private async drainFor(orgId: string): Promise<void> {
    const upload =
      (await this.uploads.getById(orgId)) ??
      SkillUseUploadAggregate.start({ orgId, at: this.clock.now() });
    let lines = await this.file.readFrom(
      upload.offset,
      SKILL_USES_LARGEST_BATCH,
    );
    while (lines.length > 0 && this.mayUpload(orgId)) {
      const batch = await this.batchOf(lines, orgId);
      if (batch.uses.length > 0 && !(await this.sent(orgId, batch.uses))) {
        return;
      }
      upload.advance(Math.max(upload.offset, batch.end), this.clock.now());
      await this.uploads.save(upload);
      if (batch.newer) {
        return;
      }
      lines = await this.file.readFrom(upload.offset, SKILL_USES_LARGEST_BATCH);
    }
  }

  private mayUpload(orgId: string): boolean {
    return !this.closed && this.server.offers(orgId, SKILL_USES_FEATURE);
  }

  private async batchOf(
    lines: readonly SkillUseFileLine[],
    orgId: string,
  ): Promise<Batch> {
    const taskOrgs = new Map<string, string | null>();
    const batch: Batch = { uses: [], end: 0, newer: false };
    for (const line of lines) {
      const use = this.readable(line);
      if (use === "newer") {
        batch.newer = true;
        return batch;
      }
      batch.end = line.end;
      if (use === null) {
        continue;
      }
      if (!taskOrgs.has(use.task)) {
        const ownership = await this.tasks.ownershipOf(use.task);
        taskOrgs.set(use.task, ownership?.orgId ?? null);
      }
      const taskOrgId = taskOrgs.get(use.task) ?? null;
      const one = this.sharing.shared(use, { orgId, taskOrgId });
      if (one !== null) {
        batch.uses.push(one);
      }
    }
    return batch;
  }

  private readable(line: SkillUseFileLine): SkillUse | null | "newer" {
    try {
      return this.lines.useOf(line.text);
    } catch (error) {
      if (!(error instanceof VersionedJsonFromNewerVersionException)) {
        throw error;
      }
      this.logger.warn(
        "a skill use written by a newer Verdikt waits for this one to be updated",
        { err: error, at: line.end },
      );
      return "newer";
    }
  }

  private async sent(
    orgId: string,
    uses: readonly SharedSkillUse[],
  ): Promise<boolean> {
    try {
      const { unfit } = await this.server.appendSkillUses({ orgId, uses });
      for (const id of unfit) {
        this.logger.warn("a skill use the server would refuse stays here", {
          id,
        });
      }
      return true;
    } catch (error) {
      if (error instanceof ServerSkillUsesRefusedException) {
        this.logger.warn(
          "the server refused a batch of skill uses, which waits for a server that takes it",
          { err: error, uses: uses.length },
        );
        return false;
      }
      if (!SERVER_WIDE.some((exception) => error instanceof exception)) {
        throw error;
      }
      this.logger.info("skill uses wait for the server", { err: error });
      return false;
    }
  }
}
