import { Command } from "@nestjs/cqrs";
import type { NotificationEventName } from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";

export interface ChooseNotificationEventProps {
  tool: string | null;
  event: NotificationEventName;
  isOn: boolean;
}

export class ChooseNotificationEventCommand extends Command<void> {
  public constructor(public readonly props: ChooseNotificationEventProps) {
    super();
  }
}
