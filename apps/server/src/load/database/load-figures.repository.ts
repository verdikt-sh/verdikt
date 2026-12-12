import { Inject, Injectable } from "@nestjs/common";
import { type RawBuilder, sql } from "kysely";

import { LOAD_DB, type LoadDb } from "~/load/database/load.tables";

export interface LoadFilters {
  since: Date;
  memberId: string | null;
}

export interface LoadOfSubjects extends LoadFilters {
  names: readonly string[];
}

export interface LoadFigures {
  key: string;
  hours: number;
  cpuMedian: number;
  cpuPeak: number;
  memoryPeak: number;
  lastHour: Date;
}

interface FiguresRow {
  key: string;
  hours: string;
  cpu_median: number;
  cpu_peak: number;
  memory_peak: string;
  last_hour: Date;
}

interface Grouping {
  subject: "task" | "repo";
  named: RawBuilder<unknown>;
  key: RawBuilder<unknown>;
}

const TASK = sql`load.task_id`;

const REPO = sql`load.repo_name`;

function eachOf(list: RawBuilder<unknown>): RawBuilder<unknown> {
  return sql`jsonb_array_elements_text((${list})::jsonb -> 'value')`;
}

const EACH_VERSION = eachOf(sql`load.versions_json`);

const EACH_COMMIT = eachOf(sql`load.commits_json`);

@Injectable()
export class LoadFiguresRepository {
  public constructor(@Inject(LOAD_DB) private readonly db: LoadDb) {}

  public async lastHours(): Promise<Map<string, Date>> {
    const rows = await this.db
      .selectFrom("member_load_hour")
      .select((eb) => ["member_id", eb.fn.max("hour").as("last_hour")])
      .groupBy("member_id")
      .execute();
    return new Map(rows.map((row) => [row.member_id, row.last_hour]));
  }

  public async taskIds({ since, memberId }: LoadFilters): Promise<string[]> {
    const rows = await this.db
      .selectFrom("member_load_hour")
      .select("task_id")
      .distinct()
      .where("subject", "=", "task")
      .where("part", "=", "all")
      .where("hour", ">=", since)
      .$if(memberId !== null, (query) =>
        query.where("member_id", "=", memberId),
      )
      .execute();
    return rows.flatMap((row) => row.task_id ?? []);
  }

  public ofTasks(load: LoadOfSubjects): Promise<LoadFigures[]> {
    return this.grouped(load, { subject: "task", named: TASK, key: TASK });
  }

  public ofRepos(load: LoadOfSubjects): Promise<LoadFigures[]> {
    return this.grouped(load, { subject: "repo", named: REPO, key: REPO });
  }

  public byVersion(load: LoadOfSubjects): Promise<LoadFigures[]> {
    return this.grouped(load, {
      subject: "repo",
      named: REPO,
      key: EACH_VERSION,
    });
  }

  public byCommit(load: LoadOfSubjects): Promise<LoadFigures[]> {
    return this.grouped(load, {
      subject: "task",
      named: TASK,
      key: EACH_COMMIT,
    });
  }

  private async grouped(
    { since, memberId, names }: LoadOfSubjects,
    { subject, named, key }: Grouping,
  ): Promise<LoadFigures[]> {
    if (names.length === 0) {
      return [];
    }
    const { rows } = await sql<FiguresRow>`
      with keyed as (
        select ${key} as key, hour, minutes, cpu_median, cpu_peak, memory_peak
        from member_load_hour as load
        where subject = ${subject}
          and part = 'all'
          and hour >= ${since}
          and (${memberId}::text is null or member_id = ${memberId})
          and ${named} in (${sql.join(names)})
      ),
      weighted as (
        select
          keyed.*,
          sum(minutes) over (
            partition by key order by cpu_median rows unbounded preceding
          ) as minutes_so_far,
          sum(minutes) over (partition by key) as minutes_in_all
        from keyed
      )
      select
        key,
        count(*) as hours,
        min(cpu_median) filter (where minutes_so_far * 2 >= minutes_in_all)
          as cpu_median,
        max(cpu_peak) as cpu_peak,
        max(memory_peak) as memory_peak,
        max(hour) as last_hour
      from weighted
      group by key
    `.execute(this.db);
    return rows.map((row) => ({
      key: row.key,
      hours: Number(row.hours),
      cpuMedian: row.cpu_median,
      cpuPeak: row.cpu_peak,
      memoryPeak: Number(row.memory_peak),
      lastHour: row.last_hour,
    }));
  }
}
