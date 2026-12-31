import { Inject, Injectable } from "@nestjs/common";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { sql } from "kysely";
import { z } from "zod";

import {
  deleteLeavingRows,
  sharesOfStoredRows,
  sizeOfLeavingRows,
} from "~/libs/postgres/leaving-rows.repository";
import { LOAD_DB, type LoadDb } from "~/load/database/load.tables";
import type {
  MemberLoadHour,
  MemberLoadHourRepositoryPort,
} from "~/load/database/member-load-hour.repository.port";
import type {
  RowDeletion,
  RowPrune,
  StoredShare,
  StoredSize,
} from "~/storage/storage.service";

const NAMES = versionedJson(z.array(z.string()));

@Injectable()
export class MemberLoadHourRepository implements MemberLoadHourRepositoryPort {
  public constructor(@Inject(LOAD_DB) private readonly db: LoadDb) {}

  public async insertMany(hours: readonly MemberLoadHour[]): Promise<number> {
    if (hours.length === 0) {
      return 0;
    }
    const inserted = await this.db
      .insertInto("member_load_hour")
      .values(
        hours.map((hour) => ({
          member_id: hour.memberId,
          device_id: hour.deviceId,
          hour: hour.hour,
          subject: hour.subject,
          subject_key: hour.subjectKey,
          part: hour.part,
          repo_name: hour.repoName,
          repo_remote: hour.repoRemote,
          task_id: hour.taskId,
          cpu_median: hour.cpuMedian,
          cpu_peak: hour.cpuPeak,
          memory_median: String(Math.round(hour.memoryMedian)),
          memory_peak: String(Math.round(hour.memoryPeak)),
          minutes: hour.minutes,
          versions_json: NAMES.stringify(hour.versions),
          commits_json: NAMES.stringify(hour.commits),
          skills_json: NAMES.stringify(hour.skills),
          flows_json: NAMES.stringify(hour.flows),
          machine_chip: hour.machine.chip,
          machine_cores: hour.machine.cores,
          machine_memory: String(Math.round(hour.machine.memoryBytes)),
          os: hour.machine.os,
          os_version: hour.machine.osVersion,
          created_at: hour.createdAt,
        })),
      )
      .onConflict((conflict) =>
        conflict
          .columns(["device_id", "hour", "subject", "subject_key", "part"])
          .doNothing(),
      )
      .executeTakeFirst();
    return Number(inserted.numInsertedOrUpdatedRows ?? 0n);
  }

  public async stored(): Promise<StoredSize> {
    const { bytes, count } = await this.db
      .selectFrom("member_load_hour")
      .select((eb) => [
        sql<string | null>`sum(pg_column_size(member_load_hour.*))`.as("bytes"),
        eb.fn.countAll<string>().as("count"),
      ])
      .executeTakeFirstOrThrow();
    return { bytes: Number(bytes), count: Number(count) };
  }

  public shares(): Promise<StoredShare[]> {
    return sharesOfStoredRows(this.db, {
      table: "member_load_hour",
      date: "hour",
      organizationId: null,
    });
  }

  public leaving(prune: RowPrune): Promise<StoredSize> {
    return sizeOfLeavingRows(this.db, {
      rows: { table: "member_load_hour", date: "hour", organizationId: null },
      ...prune,
    });
  }

  public deleteLeaving(prune: RowDeletion): Promise<void> {
    return deleteLeavingRows(this.db, {
      rows: { table: "member_load_hour", date: "hour", organizationId: null },
      ...prune,
    });
  }
}
