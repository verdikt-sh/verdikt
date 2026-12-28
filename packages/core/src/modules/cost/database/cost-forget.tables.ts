import type { CostTables } from "@repo/core/modules/cost/database/cost.tables";
import type { CostForgetOutboxTable } from "@repo/db/sqlite/tables/cost-exchange.table";
import type { InsertQueryBuilder, InsertResult } from "kysely";

type QueuedForgets = InsertQueryBuilder<
  CostTables,
  "cost_forget_outbox",
  InsertResult
>;

export function forgetQueued({
  org_id: orgId,
  task_id: taskId,
}: Pick<CostForgetOutboxTable, "org_id" | "task_id">): (
  insert: QueuedForgets,
) => QueuedForgets {
  return (insert) =>
    insert
      .columns(["org_id", "task_id", "revision"])
      .expression((eb) =>
        eb
          .selectFrom("cost_exchange")
          .select((one) => [
            "org_id",
            one.val(taskId).as("task_id"),
            one.lit(1).as("revision"),
          ])
          .where("org_id", "=", orgId),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "task_id"]).doUpdateSet((update) => ({
          revision: update("cost_forget_outbox.revision", "+", 1),
        })),
      );
}
