import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  TriggerEventActor,
  TriggerEventFields,
  TriggerEventState,
} from "@repo/core/modules/automation/domain/trigger-event/trigger-event.types";

const SEEN_AGAIN_AFTER_MS = 24 * 60 * 60_000;

interface TriggerEventProps {
  automationId: string;
  key: string;
  title: string;
  at: Date;
  by: TriggerEventActor | null;
  fields: TriggerEventFields;
  state: TriggerEventState;
  lastSeenAt: Date;
  isForgotten: boolean;
}

export interface FindTriggerEventInput extends Omit<
  TriggerEventProps,
  "lastSeenAt" | "isForgotten"
> {
  id: string;
  foundAt: Date;
}

export class TriggerEventAggregate extends Entity<TriggerEventProps> {
  public static find({
    id,
    foundAt,
    ...props
  }: FindTriggerEventInput): TriggerEventAggregate {
    return new TriggerEventAggregate({
      id,
      props: { ...props, lastSeenAt: foundAt, isForgotten: false },
      createdAt: foundAt,
      updatedAt: foundAt,
    });
  }

  public get automationId(): string {
    return this.props.automationId;
  }

  public get key(): string {
    return this.props.key;
  }

  public get title(): string {
    return this.props.title;
  }

  public get at(): Date {
    return this.props.at;
  }

  public get by(): TriggerEventActor | null {
    return this.props.by;
  }

  public get fields(): TriggerEventFields {
    return this.props.fields;
  }

  public get state(): TriggerEventState {
    return this.props.state;
  }

  public get foundAt(): Date {
    return this.createdAt;
  }

  public get lastSeenAt(): Date {
    return this.props.lastSeenAt;
  }

  public get isForgotten(): boolean {
    return this.props.isForgotten;
  }

  public seenAgain(at: Date): boolean {
    if (at.getTime() - this.props.lastSeenAt.getTime() < SEEN_AGAIN_AFTER_MS) {
      return false;
    }
    this.props.lastSeenAt = at;
    this.touch(at);
    return true;
  }
}
