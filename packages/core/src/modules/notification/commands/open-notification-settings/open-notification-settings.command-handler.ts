import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { OpenNotificationSettingsCommand } from "@repo/core/modules/notification/commands/open-notification-settings/open-notification-settings.command";
import { NotificationService } from "@repo/core/modules/notification/notification.service";

@CommandHandler(OpenNotificationSettingsCommand)
@Injectable()
export class OpenNotificationSettingsCommandHandler implements ICommandHandler<OpenNotificationSettingsCommand> {
  public constructor(private readonly notifications: NotificationService) {}

  public execute(_command: OpenNotificationSettingsCommand): Promise<void> {
    return this.notifications.openSystemSettings();
  }
}
