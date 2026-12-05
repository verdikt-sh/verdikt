import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { TestNotificationCommand } from "@repo/core/modules/notification/commands/test-notification/test-notification.command";
import type { TestNotificationResponseDto } from "@repo/core/modules/notification/commands/test-notification/test-notification.response.dto";
import { NotificationService } from "@repo/core/modules/notification/notification.service";

@CommandHandler(TestNotificationCommand)
@Injectable()
export class TestNotificationCommandHandler implements ICommandHandler<TestNotificationCommand> {
  public constructor(private readonly notifications: NotificationService) {}

  public async execute(
    _command: TestNotificationCommand,
  ): Promise<TestNotificationResponseDto> {
    return { permission: await this.notifications.test() };
  }
}
