import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ChooseNotificationEventCommand } from "@repo/core/modules/notification/commands/choose-notification-event/choose-notification-event.command";
import { NotificationService } from "@repo/core/modules/notification/notification.service";

@CommandHandler(ChooseNotificationEventCommand)
@Injectable()
export class ChooseNotificationEventCommandHandler implements ICommandHandler<ChooseNotificationEventCommand> {
  public constructor(private readonly notifications: NotificationService) {}

  public execute({ props }: ChooseNotificationEventCommand): Promise<void> {
    return this.notifications.choose(props);
  }
}
