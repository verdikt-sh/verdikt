import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { NewFlowAggregate } from "@repo/core/modules/flow/domain/new-flow/new-flow.aggregate";
import type { NewFlowTable } from "@repo/db/sqlite/tables/new-flow.table";
import type { Insertable, Selectable } from "kysely";

export class NewFlowMapper implements PersistenceMapper<
  NewFlowAggregate,
  NewFlowTable
> {
  public toDomain(row: Selectable<NewFlowTable>): NewFlowAggregate {
    return NewFlowAggregate.of({
      flowId: row.flow_id,
      name: row.name,
      path: row.path,
      request: row.request,
      taskId: row.task_id,
      sessionId: row.session_id,
      at: row.created_at,
    });
  }

  public toPersistence(flow: NewFlowAggregate): Insertable<NewFlowTable> {
    return {
      flow_id: flow.flowId,
      name: flow.name,
      path: flow.path,
      request: flow.request,
      task_id: flow.taskId,
      session_id: flow.sessionId,
      created_at: flow.createdAt,
    };
  }
}
