import { Inject, Injectable } from "@nestjs/common";
import {
  type Expression,
  type ExpressionBuilder,
  type RawBuilder,
  type SqlBool,
  sql,
} from "kysely";

import {
  deleteLeavingRows,
  sizeOfLeavingRows,
  sizeOfStoredRows,
} from "~/libs/postgres/leaving-rows";
import {
  SKILL_USES_DB,
  type SkillUsesDb,
  type SkillUsesTables,
} from "~/skill-uses/database/skill-uses.tables";
import type { FlowUse } from "~/skill-uses/domain/flow-start/flow-start.types";
import type { RowPrune, StoredSize } from "~/storage/storage.service";

const STORED_TABLES = ["skill_use", "flow_step_start"] as const;

const COUNTED_LEVELS = ["organisation", "project"] as const;

type CountedLevel = (typeof COUNTED_LEVELS)[number];

type CountedCaller = "person" | "flow" | "agent";

export interface SkillUseFilters {
  organizationId: string;
  since: Date;
  until: Date | null;
  repoName: string | null;
  memberId: string | null;
  level: CountedLevel | null;
  caller: CountedCaller | null;
}

export type FlowUseFilters = Pick<
  SkillUseFilters,
  "organizationId" | "since" | "level"
>;

export interface SkillFigures {
  skill: string;
  level: CountedLevel;
  uses: number;
  members: number;
  byPerson: number;
  byFlow: number;
  byAgent: number;
}

export interface DayUses {
  day: string;
  uses: number;
}

function matching(
  eb: ExpressionBuilder<SkillUsesTables, "skill_use">,
  filters: SkillUseFilters,
): Expression<SqlBool> {
  return eb.and([
    eb("org_id", "=", filters.organizationId),
    eb("level", "in", levelsOf(filters.level)),
    eb("at", ">=", filters.since),
    ...(filters.until === null ? [] : [eb("at", "<", filters.until)]),
    ...(filters.repoName === null ? [] : [eb("repo", "=", filters.repoName)]),
    ...(filters.memberId === null
      ? []
      : [eb("member_id", "=", filters.memberId)]),
    ...(filters.caller === null ? [] : [eb("caller", "=", filters.caller)]),
  ]);
}

function levelsOf(level: CountedLevel | null): readonly CountedLevel[] {
  return level === null ? COUNTED_LEVELS : [level];
}

function flowRepo(
  level: Expression<string | null>,
  repo: Expression<string | null>,
): RawBuilder<string | null> {
  return sql<string | null>`case when ${level} = 'project' then ${repo} end`;
}

@Injectable()
export class SkillUseFiguresRepository {
  public constructor(@Inject(SKILL_USES_DB) private readonly db: SkillUsesDb) {}

  public async skills(filters: SkillUseFilters): Promise<SkillFigures[]> {
    const rows = await this.db
      .selectFrom("skill_use")
      .select((eb) => [
        "skill",
        "level",
        eb.fn.countAll<string>().as("uses"),
        eb.fn.count<string>("member_id").distinct().as("members"),
        eb.fn
          .countAll<string>()
          .filterWhere("caller", "=", "person")
          .as("by_person"),
        eb.fn
          .countAll<string>()
          .filterWhere("caller", "=", "flow")
          .as("by_flow"),
        eb.fn
          .countAll<string>()
          .filterWhere("caller", "=", "agent")
          .as("by_agent"),
      ])
      .where((eb) => matching(eb, filters))
      .groupBy(["skill", "level"])
      .orderBy("uses", "desc")
      .orderBy("skill")
      .orderBy("level")
      .execute();
    return rows.map((row) => ({
      skill: row.skill,
      level: row.level === "organisation" ? "organisation" : "project",
      uses: Number(row.uses),
      members: Number(row.members),
      byPerson: Number(row.by_person),
      byFlow: Number(row.by_flow),
      byAgent: Number(row.by_agent),
    }));
  }

  public async count(filters: SkillUseFilters): Promise<number> {
    const { uses } = await this.db
      .selectFrom("skill_use")
      .select((eb) => eb.fn.countAll<string>().as("uses"))
      .where((eb) => matching(eb, filters))
      .executeTakeFirstOrThrow();
    return Number(uses);
  }

  public async perDay(filters: SkillUseFilters): Promise<DayUses[]> {
    const rows = await this.db
      .selectFrom("skill_use")
      .select((eb) => [
        sql<string>`to_char(${eb.ref("at")} at time zone 'UTC', 'YYYY-MM-DD')`.as(
          "day",
        ),
        eb.fn.countAll<string>().as("uses"),
      ])
      .where((eb) => matching(eb, filters))
      .groupBy("day")
      .execute();
    return rows.map((row) => ({ day: row.day, uses: Number(row.uses) }));
  }

  public async flowUses(filters: FlowUseFilters): Promise<FlowUse[]> {
    const [uses, starts] = await Promise.all([
      this.skillUsesOfFlows(filters),
      this.stepStarts(filters),
    ]);
    return [...uses, ...starts];
  }

  private async stepStarts({
    organizationId,
    since,
    level,
  }: FlowUseFilters): Promise<FlowUse[]> {
    const rows = await this.db
      .selectFrom("flow_step_start")
      .selectAll()
      .where("org_id", "=", organizationId)
      .where("flow_level", "in", levelsOf(level))
      .where("at", ">=", since)
      .orderBy("at")
      .orderBy("id")
      .execute();
    return rows.map((row) => ({
      flow: row.flow,
      level: row.flow_level,
      run: row.flow_run,
      task: row.task_id,
      memberId: row.member_id,
      repo: row.repo,
      step: row.flow_step,
      steps: row.flow_steps,
      highestStep: row.flow_step,
      at: row.at,
      kind: "flow step start",
    }));
  }

  private async skillUsesOfFlows({
    organizationId,
    since,
    level,
  }: FlowUseFilters): Promise<FlowUse[]> {
    const rows = await this.db
      .selectFrom("skill_use")
      .innerJoin(
        (eb) =>
          eb
            .selectFrom("skill_use")
            .select((seen) => [
              "flow",
              "flow_level",
              flowRepo(seen.ref("flow_level"), seen.ref("repo")).as(
                "flow_repo",
              ),
              seen.fn.max("flow_step").as("highest_step"),
            ])
            .where("org_id", "=", organizationId)
            .where("flow_level", "in", levelsOf(level))
            .groupBy(["flow", "flow_level", "flow_repo"])
            .as("seen"),
        (join) =>
          join
            .onRef("seen.flow", "=", "skill_use.flow")
            .onRef("seen.flow_level", "=", "skill_use.flow_level")
            .on((eb) =>
              eb(
                "seen.flow_repo",
                "is not distinct from",
                flowRepo(
                  eb.ref("skill_use.flow_level"),
                  eb.ref("skill_use.repo"),
                ),
              ),
            ),
      )
      .select([
        "skill_use.flow",
        "skill_use.flow_level",
        "skill_use.flow_run",
        "skill_use.task_id",
        "skill_use.member_id",
        "skill_use.repo",
        "skill_use.flow_step",
        "skill_use.flow_steps",
        "seen.highest_step",
        "skill_use.at",
      ])
      .where("skill_use.org_id", "=", organizationId)
      .where("skill_use.flow_level", "in", levelsOf(level))
      .where("skill_use.at", ">=", since)
      .orderBy("skill_use.at")
      .orderBy("skill_use.id")
      .execute();
    return rows.flatMap((row) =>
      row.flow === null ||
      row.flow_level === null ||
      row.flow_run === null ||
      row.flow_step === null
        ? []
        : {
            flow: row.flow,
            level: row.flow_level,
            run: row.flow_run,
            task: row.task_id,
            memberId: row.member_id,
            repo: row.repo,
            step: row.flow_step,
            steps: row.flow_steps,
            highestStep: row.highest_step ?? row.flow_step,
            at: row.at,
            kind: "skill use" as const,
          },
    );
  }

  public stored(organizationId: string): Promise<StoredSize> {
    return sizeOfStoredRows(this.db, this.storedRows(organizationId));
  }

  public leaving(organizationId: string, prune: RowPrune): Promise<StoredSize> {
    return sizeOfLeavingRows(this.db, {
      rows: this.storedRows(organizationId),
      ...prune,
    });
  }

  public deleteLeaving(organizationId: string, prune: RowPrune): Promise<void> {
    return deleteLeavingRows(this.db, {
      rows: this.storedRows(organizationId),
      ...prune,
    });
  }

  private storedRows(organizationId: string): {
    table: typeof STORED_TABLES;
    date: "at";
    organizationId: string;
  } {
    return { table: STORED_TABLES, date: "at", organizationId };
  }
}
