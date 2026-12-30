import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type {
  ToolCallRepositoryPort,
  ToolCallStep,
} from "@repo/core/modules/tool/database/tool-call/tool-call.repository.port";
import {
  TOOL_DB,
  type ToolDb,
  type ToolTables,
} from "@repo/core/modules/tool/database/tool.tables";
import { ToolCallAggregate } from "@repo/core/modules/tool/domain/tool-call/tool-call.aggregate";
import { ToolCallMapper } from "@repo/core/modules/tool/mappers/tool-call.mapper";
import type { Expression, ExpressionBuilder, SqlBool } from "kysely";

function sameOrg(
  orgId: string | null,
): (eb: ExpressionBuilder<ToolTables, "tool_call">) => Expression<SqlBool> {
  return (eb) =>
    orgId === null ? eb("org_id", "is", null) : eb("org_id", "=", orgId);
}

@Injectable()
export class ToolCallRepository implements ToolCallRepositoryPort {
  readonly #mapper = new ToolCallMapper();

  public constructor(@Inject(TOOL_DB) private readonly db: ToolDb) {}

  public async findAll(): Promise<ToolCallAggregate[]> {
    const rows = await this.db
      .selectFrom("tool_call")
      .selectAll()
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findUnfinished(): Promise<ToolCallAggregate[]> {
    const rows = await this.db
      .selectFrom("tool_call")
      .selectAll()
      .where("ended_at", "is", null)
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findOfStep({
    runId,
    seq,
    attempt,
  }: ToolCallStep): Promise<ToolCallAggregate[]> {
    const rows = await this.db
      .selectFrom("tool_call")
      .selectAll()
      .where("run_id", "=", runId)
      .where("step_seq", "=", seq)
      .where("step_attempt", "=", attempt)
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<ToolCallAggregate | null> {
    const row = await this.db
      .selectFrom("tool_call")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async open(call: ToolCallAggregate, kept: number): Promise<void> {
    const row = this.#mapper.toPersistence(call);
    await this.db.transaction().execute(async (trx) => {
      await trx.insertInto("tool_call").values(row).execute();
      await trx
        .deleteFrom("tool_call")
        .where("root", "=", call.root)
        .where("tool", "=", call.tool)
        .where(sameOrg(call.orgId))
        .where("ended_at", "is not", null)
        .where(
          "id",
          "not in",
          trx
            .selectFrom("tool_call")
            .select("id")
            .where("root", "=", call.root)
            .where("tool", "=", call.tool)
            .where(sameOrg(call.orgId))
            .orderBy("created_at", "desc")
            .orderBy("id", "desc")
            .limit(kept),
        )
        .execute();
    });
  }

  public async moveTask(taskId: string, orgId: string | null): Promise<void> {
    await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .updateTable("tool_call")
          .set({ org_id: orgId })
          .where("task_id", "=", taskId)
          .execute(),
      );
  }

  public async save(
    calls: ToolCallAggregate | readonly ToolCallAggregate[],
  ): Promise<void> {
    const rows = (calls instanceof ToolCallAggregate ? [calls] : calls).map(
      (call) => this.#mapper.toPersistence(call),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("tool_call")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            fingerprint: update.ref("excluded.fingerprint"),
            arguments: update.ref("excluded.arguments"),
            status: update.ref("excluded.status"),
            ending: update.ref("excluded.ending"),
            exit_code: update.ref("excluded.exit_code"),
            failure: update.ref("excluded.failure"),
            result: update.ref("excluded.result"),
            log: update.ref("excluded.log"),
            started_at: update.ref("excluded.started_at"),
            ended_at: update.ref("excluded.ended_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(call: ToolCallAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("tool_call")
          .where("id", "=", call.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
