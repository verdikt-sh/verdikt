import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AddNotifierToolCommand } from "@repo/core/modules/notification/commands/add-notifier-tool/add-notifier-tool.command";
import type { AddNotifierToolResponseDto } from "@repo/core/modules/notification/commands/add-notifier-tool/add-notifier-tool.response.dto";
import { NotificationService } from "@repo/core/modules/notification/notification.service";

@CommandHandler(AddNotifierToolCommand)
@Injectable()
export class AddNotifierToolCommandHandler implements ICommandHandler<AddNotifierToolCommand> {
  public constructor(private readonly notifications: NotificationService) {}

  public execute({
    props,
  }: AddNotifierToolCommand): Promise<AddNotifierToolResponseDto> {
    return this.notifications.addTool(props);
  }
}
