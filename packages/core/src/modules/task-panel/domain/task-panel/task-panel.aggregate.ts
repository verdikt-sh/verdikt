import { Entity } from "@repo/core/libs/ddd/entity.base";
import {
  type TaskPanel,
  TASK_PANEL_JSON,
} from "@repo/core/modules/task-panel/domain/task-panel/task-panel.catalog";

export interface TaskPanelProps {
  panel: TaskPanel;
  lastSessionId: string | null;
  savedAt: number;
}

export interface KeepTaskPanelInput extends TaskPanelProps {
  taskId: string;
  at: Date;
}

export class TaskPanelAggregate extends Entity<TaskPanelProps> {
  public static keep(input: KeepTaskPanelInput): TaskPanelAggregate {
    return new TaskPanelAggregate({
      id: input.taskId,
      props: {
        panel: input.panel,
        lastSessionId: input.lastSessionId,
        savedAt: input.savedAt,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get taskId(): string {
    return this.id;
  }

  public get panel(): TaskPanel {
    return this.props.panel;
  }

  public get lastSessionId(): string | null {
    return this.props.lastSessionId;
  }

  public get savedAt(): number {
    return this.props.savedAt;
  }

  public encodedPanel(): string {
    return TASK_PANEL_JSON.stringify(this.props.panel);
  }
}
