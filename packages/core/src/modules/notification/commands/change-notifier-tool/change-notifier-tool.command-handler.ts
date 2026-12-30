import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ChangeNotifierToolCommand } from "@repo/core/modules/notification/commands/change-notifier-tool/change-notifier-tool.command";
import { NotificationService } from "@repo/core/modules/notification/notification.service";

@CommandHandler(ChangeNotifierToolCommand)
@Injectable()
export class ChangeNotifierToolCommandHandler implements ICommandHandler<ChangeNotifierToolCommand> {
  public constructor(private readonly notifications: NotificationService) {}

  public execute({ props }: ChangeNotifierToolCommand): Promise<void> {
    return this.notifications.changeTool(props);
  }
}
