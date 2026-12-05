import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { TaskPanelAggregate } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.aggregate";
import { TASK_PANEL_JSON } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.catalog";
import type { TaskPanelTable } from "@repo/db/sqlite/tables/task-panel.table";
import type { Insertable, Selectable } from "kysely";

export class TaskPanelMapper implements PersistenceMapper<
  TaskPanelAggregate,
  TaskPanelTable
> {
  public toDomain(row: Selectable<TaskPanelTable>): TaskPanelAggregate {
    return new TaskPanelAggregate({
      id: row.task_id,
      props: {
        panel: TASK_PANEL_JSON.parse(row.panel),
        lastSessionId: row.last_session_id,
        savedAt: row.saved_at,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(panel: TaskPanelAggregate): Insertable<TaskPanelTable> {
    return {
      task_id: panel.taskId,
      panel: panel.encodedPanel(),
      last_session_id: panel.lastSessionId,
      saved_at: panel.savedAt,
      created_at: panel.createdAt,
      updated_at: panel.updatedAt,
    };
  }
}
