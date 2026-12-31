import { Inject, Injectable } from "@nestjs/common";
import {
  type Expression,
  type ExpressionBuilder,
  type SqlBool,
  sql,
} from "kysely";

import type {
  FrictionFilters,
  FrictionRepositoryPort,
  MemberFriction,
  ReadFriction,
} from "~/frictions/database/friction.repository.port";
import {
  FRICTIONS_DB,
  type FrictionsDb,
  type FrictionsTables,
} from "~/frictions/database/frictions.tables";
import {
  deleteLeavingRows,
  sharesOfStoredRows,
  sizeOfLeavingRows,
} from "~/libs/postgres/leaving-rows.repository";
import type {
  RowDeletion,
  RowPrune,
  StoredShare,
  StoredSize,
} from "~/storage/storage.service";

function matching(
  eb: ExpressionBuilder<FrictionsTables, "friction">,
  filters: FrictionFilters,
): Expression<SqlBool> {
  return eb.and([
    eb("org_id", "=", filters.orgId),
    eb("reported_at", ">=", filters.since),
    ...(filters.until === null ? [] : [eb("reported_at", "<", filters.until)]),
    ...(filters.repoName === null
      ? []
      : [eb("repo_name", "=", filters.repoName)]),
    ...(filters.memberId === null
      ? []
      : [eb("member_id", "=", filters.memberId)]),
    ...(filters.search === ""
      ? []
      : [
          sql<SqlBool>`position(lower(${filters.search}) in lower(${eb.ref("sentence")})) > 0`,
        ]),
  ]);
}

@Injectable()
export class FrictionRepository implements FrictionRepositoryPort {
  public constructor(@Inject(FRICTIONS_DB) private readonly db: FrictionsDb) {}

  public async insertMany(
    frictions: readonly MemberFriction[],
  ): Promise<number> {
    if (frictions.length === 0) {
      return 0;
    }
    const stored = await this.db
      .insertInto("friction")
      .values(
        frictions.map((friction) => ({
          member_id: friction.memberId,
          id: friction.id,
          org_id: friction.orgId,
          task_id: friction.taskId,
          session_id: friction.sessionId,
          repo_name: friction.repoName,
          repo_remote: friction.repoRemote,
          sentence: friction.sentence,
          model: friction.model,
          claude_code_version: friction.claudeCodeVersion,
          agent: friction.agent,
          agent_version: friction.agentVersion,
          reported_at: friction.reportedAt,
          received_at: friction.receivedAt,
        })),
      )
      .onConflict((conflict) =>
        conflict.columns(["member_id", "id"]).doNothing(),
      )
      .returning("id")
      .execute();
    return stored.length;
  }

  public async page(
    filters: FrictionFilters,
    limit: number,
  ): Promise<ReadFriction[]> {
    const rows = await this.db
      .selectFrom("friction")
      .select([
        "id",
        "member_id",
        "task_id",
        "repo_name",
        "sentence",
        "reported_at",
      ])
      .where((eb) => matching(eb, filters))
      .orderBy("reported_at", "desc")
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return rows.map((row) => ({
      id: row.id,
      memberId: row.member_id,
      taskId: row.task_id,
      repoName: row.repo_name,
      sentence: row.sentence,
      reportedAt: row.reported_at,
    }));
  }

  public async count(filters: FrictionFilters): Promise<number> {
    const { counted } = await this.db
      .selectFrom("friction")
      .select((eb) => eb.fn.countAll<string>().as("counted"))
      .where((eb) => matching(eb, filters))
      .executeTakeFirstOrThrow();
    return Number(counted);
  }

  public async repoNames(
    orgId: string,
    memberId: string | null,
  ): Promise<string[]> {
    const rows = await this.db
      .selectFrom("friction")
      .select("repo_name")
      .distinct()
      .where("org_id", "=", orgId)
      .$if(memberId !== null, (query) =>
        query.where("member_id", "=", memberId),
      )
      .execute();
    return rows.map((row) => row.repo_name);
  }

  public async stored(orgId: string): Promise<StoredSize> {
    const { bytes, count } = await this.db
      .selectFrom("friction")
      .select((eb) => [
        sql<string | null>`sum(pg_column_size(friction.*))`.as("bytes"),
        eb.fn.countAll<string>().as("count"),
      ])
      .where("org_id", "=", orgId)
      .executeTakeFirstOrThrow();
    return { bytes: Number(bytes), count: Number(count) };
  }

  public shares(organizationId: string): Promise<StoredShare[]> {
    return sharesOfStoredRows(this.db, {
      table: "friction",
      date: "reported_at",
      organizationId,
    });
  }

  public leaving(organizationId: string, prune: RowPrune): Promise<StoredSize> {
    return sizeOfLeavingRows(this.db, {
      rows: { table: "friction", date: "reported_at", organizationId },
      ...prune,
    });
  }

  public deleteLeaving(
    organizationId: string,
    prune: RowDeletion,
  ): Promise<void> {
    return deleteLeavingRows(this.db, {
      rows: { table: "friction", date: "reported_at", organizationId },
      ...prune,
    });
  }
}
