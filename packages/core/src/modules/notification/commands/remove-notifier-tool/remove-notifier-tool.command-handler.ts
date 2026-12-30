import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RemoveNotifierToolCommand } from "@repo/core/modules/notification/commands/remove-notifier-tool/remove-notifier-tool.command";
import { NotificationService } from "@repo/core/modules/notification/notification.service";

@CommandHandler(RemoveNotifierToolCommand)
@Injectable()
export class RemoveNotifierToolCommandHandler implements ICommandHandler<RemoveNotifierToolCommand> {
  public constructor(private readonly notifications: NotificationService) {}

  public execute({ props }: RemoveNotifierToolCommand): Promise<void> {
    return this.notifications.removeTool(props.name);
  }
}
