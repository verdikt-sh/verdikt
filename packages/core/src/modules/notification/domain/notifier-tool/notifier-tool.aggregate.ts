import { Entity } from "@repo/core/libs/ddd/entity.base";
import {
  type EventChanges,
  EventChoicesVO,
} from "@repo/core/modules/notification/domain/notification-event/event-choices/event-choices.vo";
import {
  NOTIFICATION_EVENTS,
  type NotificationEventName,
} from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";
import type { NotificationAsk } from "@repo/core/modules/notification/domain/notification/notification.types";

export type NotifierToolSends = "always" | "away";

export interface NotifierToolSettings {
  sends: NotifierToolSends;
  answers: boolean;
  replies: boolean;
  mutedRepos: readonly string[];
}

export type NotifierToolChange = {
  [Name in keyof NotifierToolSettings]?: NotifierToolSettings[Name] | null;
};

export interface NotifierToolProps extends NotifierToolSettings {
  events: EventChanges;
}

export interface AddNotifierToolInput {
  name: string;
  at: Date;
}

export interface ChooseEventInput {
  event: NotificationEventName;
  isOn: boolean;
  at: Date;
}

export class NotifierToolAggregate extends Entity<NotifierToolProps> {
  public static add({ name, at }: AddNotifierToolInput): NotifierToolAggregate {
    return new NotifierToolAggregate({
      id: name,
      props: {
        sends: "away",
        answers: true,
        replies: false,
        mutedRepos: [],
        events: {},
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get name(): string {
    return this.id;
  }

  public get settings(): NotifierToolSettings {
    const { sends, answers, replies, mutedRepos } = this.props;
    return { sends, answers, replies, mutedRepos };
  }

  public get eventChanges(): EventChanges {
    return this.props.events;
  }

  public get waitsUntilAway(): boolean {
    return this.props.sends === "away";
  }

  public events(): NotificationEventName[] {
    return this.choices().events();
  }

  public wants(event: NotificationEventName): boolean {
    return this.choices().has(event);
  }

  public hears(event: NotificationEventName, repoId: string | null): boolean {
    return (
      this.wants(event) &&
      (repoId === null ||
        NOTIFICATION_EVENTS[event].group === "needs-you" ||
        !this.props.mutedRepos.includes(repoId))
    );
  }

  public takes(ask: NotificationAsk): boolean {
    return ask.kind === "reply" ? this.props.replies : this.props.answers;
  }

  public choose({ event, isOn, at }: ChooseEventInput): void {
    this.props.events = this.choices().with(event, isOn).changes;
    this.touch(at);
  }

  public change(change: NotifierToolChange, at: Date): void {
    const { sends, answers, replies, mutedRepos } = this.props;
    this.props.sends = change.sends ?? sends;
    this.props.answers = change.answers ?? answers;
    this.props.replies = change.replies ?? replies;
    this.props.mutedRepos = change.mutedRepos ?? mutedRepos;
    this.touch(at);
  }

  private choices(): EventChoicesVO {
    return new EventChoicesVO({
      place: "toTools",
      changes: this.props.events,
    });
  }
}
