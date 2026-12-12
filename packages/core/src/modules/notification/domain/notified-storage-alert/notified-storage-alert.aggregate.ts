import { type AggregateID, Entity } from "@repo/core/libs/ddd/entity.base";

export interface NotifiedStorageAlertProps {
  orgId: string;
  subject: string;
}

export interface NotifiedStorageAlertInput extends NotifiedStorageAlertProps {
  since: Date;
}

const SEPARATOR = ":";

export class NotifiedStorageAlertAggregate extends Entity<NotifiedStorageAlertProps> {
  public static of({
    orgId,
    subject,
    since,
  }: NotifiedStorageAlertInput): NotifiedStorageAlertAggregate {
    return new NotifiedStorageAlertAggregate({
      id: `${orgId}${SEPARATOR}${subject}`,
      props: { orgId, subject },
      createdAt: since,
      updatedAt: since,
    });
  }

  public static keyOf(id: AggregateID): NotifiedStorageAlertProps {
    const end = id.indexOf(SEPARATOR);
    return end === -1
      ? { orgId: id, subject: "" }
      : { orgId: id.slice(0, end), subject: id.slice(end + 1) };
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get subject(): string {
    return this.props.subject;
  }

  public get since(): Date {
    return this.createdAt;
  }
}
