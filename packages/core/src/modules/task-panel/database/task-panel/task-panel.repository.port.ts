import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { TaskPanelAggregate } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.aggregate";

export const TASK_PANEL_REPOSITORY = Symbol("TASK_PANEL_REPOSITORY");

export interface TaskPanelRepositoryPort extends RepositoryPort<TaskPanelAggregate> {
  deleteByTask(taskId: string): Promise<void>;
}
