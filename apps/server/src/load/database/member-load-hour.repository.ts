import { Inject, Injectable } from "@nestjs/common";

import { LOAD_DB, type LoadDb } from "~/load/database/load.tables";

interface LoadMachine {
  chip: string;
  cores: number;
  memoryBytes: number;
  os: string;
  osVersion: string;
}

export interface MemberLoadHour {
  memberId: string;
  deviceId: string;
  hour: Date;
  subject: string;
  subjectKey: string;
  part: string;
  repoName: string | null;
  repoRemote: string | null;
  taskId: string | null;
  cpuMedian: number;
  cpuPeak: number;
  memoryMedian: number;
  memoryPeak: number;
  minutes: number;
  versions: string[];
  commits: string[];
  skills: string[];
  flows: string[];
  machine: LoadMachine;
  createdAt: Date;
}

@Injectable()
export class MemberLoadHourRepository {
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
          versions: hour.versions,
          commits: hour.commits,
          skills: hour.skills,
          flows: hour.flows,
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
}
