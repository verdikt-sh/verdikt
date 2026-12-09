import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { StoredLoadGroup } from "@repo/core/modules/load/domain/load-group/load-group.vo";

export interface LoadUploadPosition {
  hour: Date;
  group: StoredLoadGroup | null;
}

export interface LoadUploadProps {
  organisationId: string;
  memberId: string;
  sent: LoadUploadPosition;
}

export interface StartLoadUploadInput {
  organisationId: string;
  memberId: string;
  since: Date;
}

const ID_SEPARATOR = "/";

export class LoadUploadAggregate extends Entity<LoadUploadProps> {
  public static idOf(organisationId: string, memberId: string): string {
    return `${organisationId}${ID_SEPARATOR}${memberId}`;
  }

  public static membershipOf(
    id: string,
  ): { organisationId: string; memberId: string } | null {
    const at = id.indexOf(ID_SEPARATOR);
    return at < 0
      ? null
      : { organisationId: id.slice(0, at), memberId: id.slice(at + 1) };
  }

  public static start(input: StartLoadUploadInput): LoadUploadAggregate {
    return new LoadUploadAggregate({
      id: LoadUploadAggregate.idOf(input.organisationId, input.memberId),
      props: {
        organisationId: input.organisationId,
        memberId: input.memberId,
        sent: { hour: input.since, group: null },
      },
      createdAt: input.since,
      updatedAt: input.since,
    });
  }

  public get organisationId(): string {
    return this.props.organisationId;
  }

  public get memberId(): string {
    return this.props.memberId;
  }

  public get sent(): LoadUploadPosition {
    return this.props.sent;
  }

  public from(since: Date): LoadUploadPosition {
    const { hour, group } = this.props.sent;
    const sameHour = hour.getTime() === since.getTime();
    return hour > since || (sameHour && group !== null)
      ? this.props.sent
      : { hour: since, group: null };
  }

  public sentThrough(position: LoadUploadPosition, at: Date): void {
    this.props.sent = {
      hour: position.hour,
      group: position.group === null ? null : { ...position.group },
    };
    this.touch(at);
  }
}
