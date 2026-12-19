import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { FlowChangeAggregate } from "@repo/core/modules/flow/domain/flow-change/flow-change.aggregate";
import type { FlowChangeTable } from "@repo/db/sqlite/tables/flow-change.table";
import type { Insertable, Selectable } from "kysely";

export class FlowChangeMapper implements PersistenceMapper<
  FlowChangeAggregate,
  FlowChangeTable
> {
  public toDomain(row: Selectable<FlowChangeTable>): FlowChangeAggregate {
    return FlowChangeAggregate.of({
      flowId: row.flow_id,
      taskId: row.task_id,
      sessionId: row.session_id,
      before: row.before,
      at: row.created_at,
    });
  }

  public toPersistence(
    change: FlowChangeAggregate,
  ): Insertable<FlowChangeTable> {
    return {
      flow_id: change.flowId,
      task_id: change.taskId,
      session_id: change.sessionId,
      before: change.before,
      created_at: change.createdAt,
    };
  }
}
