import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import {
  NOTIFICATION_EVENT_NAMES,
  NOTIFICATION_EVENTS,
  type NotificationEventName,
} from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";

export type EventChanges = Readonly<Record<string, boolean>>;

interface EventChoices {
  place: "onDevice" | "toTools";
  changes: EventChanges;
}

export class EventChoicesVO extends ValueObject<EventChoices> {
  public get changes(): EventChanges {
    return this.props.changes;
  }

  public has(event: NotificationEventName): boolean {
    const { changes, place } = this.props;
    return changes[event] ?? NOTIFICATION_EVENTS[event][place];
  }

  public events(): NotificationEventName[] {
    return NOTIFICATION_EVENT_NAMES.filter((event) => this.has(event));
  }

  public with(event: NotificationEventName, isOn: boolean): EventChoicesVO {
    const { place, changes } = this.props;
    const others = Object.entries(changes).filter(([name]) => name !== event);
    return new EventChoicesVO({
      place,
      changes: Object.fromEntries(
        isOn === NOTIFICATION_EVENTS[event][place]
          ? others
          : [...others, [event, isOn]],
      ),
    });
  }

  protected validate(): void {}
}
