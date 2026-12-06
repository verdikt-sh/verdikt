import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  TASK_PANEL_REPOSITORY,
  type TaskPanelRepositoryPort,
} from "@repo/core/modules/task-panel/database/task-panel/task-panel.repository.port";
import { TaskPanelAggregate } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.aggregate";
import type { TaskPanel } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.catalog";

export type {
  TaskPanel,
  PanelTab,
} from "@repo/core/modules/task-panel/domain/task-panel/task-panel.catalog";

export interface TaskPanelCopy extends TaskPanel {
  taskId: string;
  lastSessionId: string | null;
  savedAt: number;
}

function copyOf(panel: TaskPanelAggregate): TaskPanelCopy {
  return {
    taskId: panel.taskId,
    ...panel.panel,
    lastSessionId: panel.lastSessionId,
    savedAt: panel.savedAt,
  };
}

@Injectable()
export class TaskPanelService {
  public constructor(
    @Inject(TASK_PANEL_REPOSITORY)
    private readonly panels: TaskPanelRepositoryPort,
    private readonly clock: ClockService,
  ) {}

  public async keep(copy: TaskPanelCopy): Promise<void> {
    await this.panels.save(
      TaskPanelAggregate.keep({
        taskId: copy.taskId,
        panel: {
          tabs: copy.tabs,
          active: copy.active,
          full: copy.full,
          dw: copy.dw,
          search: copy.search,
          viewPosition: copy.viewPosition,
        },
        lastSessionId: copy.lastSessionId,
        savedAt: copy.savedAt,
        at: this.clock.now(),
      }),
    );
  }

  public async list(): Promise<TaskPanelCopy[]> {
    const panels = await this.panels.findAll();
    return panels.map((panel) => copyOf(panel));
  }

  public forgetTask(taskId: string): Promise<void> {
    return this.panels.deleteByTask(taskId);
  }
}
