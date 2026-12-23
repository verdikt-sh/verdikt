import { Inject, Injectable } from "@nestjs/common";
import { VersionedJsonFromNewerVersionException } from "@repo/core/libs/exceptions/exception";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  SKILL_USE_FILE_PORT,
  type SkillUseFileLine,
  type SkillUseFilePort,
} from "@repo/core/modules/skill-use/adapters/skill-use-file/skill-use-file.port";
import { SkillUseLineDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-line/skill-use-line.domain-service";
import type {
  SharingScope,
  SkillUseEntry,
} from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { TaskService } from "@repo/core/modules/task/task.service";
import { SKILL_USES_LARGEST_BATCH } from "@repo/server-contract/shared-skill-use";

export interface PlacedLine<Line> {
  line: Line;
  end: number;
}

export interface SkillUseBatch<Line> {
  lines: PlacedLine<Line>[];
  end: number;
}

export interface BatchInput<Line> {
  orgId: string;
  from: number;
  sharedOf: (entry: SkillUseEntry, scope: SharingScope) => Line | null;
}

@Injectable()
export class SkillUseBatchService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(SKILL_USE_FILE_PORT) private readonly file: SkillUseFilePort,
    private readonly lines: SkillUseLineDomainService,
    private readonly tasks: TaskService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "skill-use-batch" });
  }

  public async readFrom<Line>({
    orgId,
    from,
    sharedOf,
  }: BatchInput<Line>): Promise<SkillUseBatch<Line>> {
    const taskOrgs = new Map<string, string | null>();
    const batch: SkillUseBatch<Line> = { lines: [], end: from };
    for (const { text, end } of await this.file.readFrom(
      from,
      SKILL_USES_LARGEST_BATCH,
    )) {
      const entry = this.readable({ text, end });
      if (entry === "newer") {
        return batch;
      }
      batch.end = end;
      if (entry === null) {
        continue;
      }
      const { task } = entry.kind === "skill use" ? entry.use : entry.start;
      if (!taskOrgs.has(task)) {
        const ownership = await this.tasks.ownershipOf(task);
        taskOrgs.set(task, ownership?.orgId ?? null);
      }
      const line = sharedOf(entry, {
        orgId,
        taskOrgId: taskOrgs.get(task) ?? null,
      });
      if (line !== null) {
        batch.lines.push({ line, end });
      }
    }
    return batch;
  }

  private readable(line: SkillUseFileLine): SkillUseEntry | null | "newer" {
    try {
      return this.lines.entryOf(line.text);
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
}
