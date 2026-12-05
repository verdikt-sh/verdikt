import { Command } from "@nestjs/cqrs";
import type { TaskPanelCopy } from "@repo/core/modules/task-panel/task-panel.service";

export class KeepTaskPanelCommand extends Command<void> {
  public constructor(public readonly props: TaskPanelCopy) {
    super();
  }
}
