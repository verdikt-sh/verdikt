import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { KeepTaskPanelCommand } from "@repo/core/modules/task-panel/commands/keep-task-panel/keep-task-panel.command";
import { TaskPanelService } from "@repo/core/modules/task-panel/task-panel.service";

@CommandHandler(KeepTaskPanelCommand)
@Injectable()
export class KeepTaskPanelCommandHandler implements ICommandHandler<KeepTaskPanelCommand> {
  public constructor(private readonly panels: TaskPanelService) {}

  public async execute({ props }: KeepTaskPanelCommand): Promise<void> {
    await this.panels.keep(props);
  }
}
