import { Command } from "@nestjs/cqrs";
import type { TestNotificationResponseDto } from "@repo/core/modules/notification/commands/test-notification/test-notification.response.dto";

export class TestNotificationCommand extends Command<TestNotificationResponseDto> {}
