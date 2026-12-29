import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { TestNotifierToolCommand } from "@repo/core/modules/notification/commands/test-notifier-tool/test-notifier-tool.command";
import { NotificationService } from "@repo/core/modules/notification/notification.service";

@CommandHandler(TestNotifierToolCommand)
@Injectable()
export class TestNotifierToolCommandHandler implements ICommandHandler<TestNotifierToolCommand> {
  public constructor(private readonly notifications: NotificationService) {}

  public execute({ props }: TestNotifierToolCommand): Promise<void> {
    return this.notifications.testTool(props.name);
  }
}
