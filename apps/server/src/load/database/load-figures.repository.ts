import { Inject, Injectable } from "@nestjs/common";
import { type RawBuilder, sql } from "kysely";

import type {
  LoadFilters,
  LoadOfRepos,
  LoadOfSubjects,
  LoadFigures,
  LoadFiguresRepositoryPort,
} from "~/load/database/load-figures.repository.port";
import { LOAD_DB, type LoadDb } from "~/load/database/load.tables";

interface FiguresRow {
  key: string;
  hours: string;
  cpu_median: number;
  cpu_peak: number;
  memory_peak: string;
  last_hour: Date;
}

interface Grouping {
  named: RawBuilder<unknown>;
  key: RawBuilder<unknown>;
}

interface RepoGrouping {
  joined: RawBuilder<unknown>;
  key: RawBuilder<unknown>;
}

const TASK = sql`load.task_id`;

function eachOf(list: RawBuilder<unknown>): RawBuilder<unknown> {
  return sql`jsonb_array_elements_text((${list})::jsonb -> 'value')`;
}

const EACH_COMMIT = eachOf(sql`load.commits_json`);

const BY_REPO: RepoGrouping = { joined: sql``, key: sql`scope.repo` };

const BY_VERSION: RepoGrouping = {
  joined: sql`cross join lateral ${eachOf(sql`load.versions_json`)} as version`,
  key: sql`version`,
};

function wholeTasks({ since, memberId }: LoadFilters): RawBuilder<unknown> {
  return sql`load.subject = 'task'
    and load.part = 'all'
    and load.hour >= ${since}
    and (${memberId}::text is null or load.member_id = ${memberId})`;
}

@Injectable()
export class LoadFiguresRepository implements LoadFiguresRepositoryPort {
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
    return this.ofEachTask(load, { named: TASK, key: TASK });
  }

  public ofRepos(load: LoadOfRepos): Promise<LoadFigures[]> {
    return this.ofEachRepoHour(load, BY_REPO);
  }

  public byVersion(load: LoadOfRepos): Promise<LoadFigures[]> {
    return this.ofEachRepoHour(load, BY_VERSION);
  }

  public byCommit(load: LoadOfSubjects): Promise<LoadFigures[]> {
    return this.ofEachTask(load, { named: TASK, key: EACH_COMMIT });
  }

  private ofEachTask(
    { names, ...filters }: LoadOfSubjects,
    { named, key }: Grouping,
  ): Promise<LoadFigures[]> {
    if (names.length === 0) {
      return Promise.resolve([]);
    }
    return this.figures(sql`
      select ${key} as key, hour, minutes, cpu_median, cpu_peak, memory_peak
      from member_load_hour as load
      where ${wholeTasks(filters)}
        and ${named} in (${sql.join(names)})
    `);
  }

  private ofEachRepoHour(
    { repoOfTask, ...filters }: LoadOfRepos,
    { joined, key }: RepoGrouping,
  ): Promise<LoadFigures[]> {
    if (repoOfTask.size === 0) {
      return Promise.resolve([]);
    }
    const scope = sql.join(
      [...repoOfTask].map(
        ([task, repo]) => sql`(${task}::text, ${repo}::text)`,
      ),
    );
    return this.figures(sql`
      select
        ${key} as key,
        load.hour,
        max(load.minutes) as minutes,
        sum(load.cpu_median)::real as cpu_median,
        sum(load.cpu_peak)::real as cpu_peak,
        sum(load.memory_peak) as memory_peak
      from member_load_hour as load
      join (values ${scope}) as scope(task_id, repo)
        on scope.task_id = load.task_id
      ${joined}
      where ${wholeTasks(filters)}
      group by 1, load.member_id, load.device_id, load.hour
    `);
  }

  private async figures(source: RawBuilder<unknown>): Promise<LoadFigures[]> {
    const { rows } = await sql<FiguresRow>`
      with keyed as (${source}),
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
