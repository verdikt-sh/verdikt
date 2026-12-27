import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { FlowConversationAggregate } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.aggregate";
import type { FlowConversationTable } from "@repo/db/sqlite/tables/flow-conversation.table";
import type { Insertable, Selectable } from "kysely";

export class FlowConversationMapper implements PersistenceMapper<
  FlowConversationAggregate,
  FlowConversationTable
> {
  public toDomain(
    row: Selectable<FlowConversationTable>,
  ): FlowConversationAggregate {
    return FlowConversationAggregate.of({
      kind: row.kind,
      repoId: row.repo_id,
      taskId: row.task_id,
      sessionId: row.session_id,
      flowId: row.flow_id,
      flowName: row.flow_name,
      level: row.level,
      path: row.path,
      request: row.request,
      purpose: row.purpose,
      before: row.before,
      writtenAt: row.written_at,
      at: row.created_at,
    });
  }

  public toPersistence(
    conversation: FlowConversationAggregate,
  ): Insertable<FlowConversationTable> {
    return {
      task_id: conversation.taskId,
      session_id: conversation.sessionId,
      flow_id: conversation.flowId,
      flow_name: conversation.flowName,
      level: conversation.level,
      path: conversation.path,
      request: conversation.request,
      purpose: conversation.purpose,
      before: conversation.before,
      written_at: conversation.writtenAt,
      created_at: conversation.createdAt,
      kind: conversation.kind,
      repo_id: conversation.repoId,
    };
  }
}
