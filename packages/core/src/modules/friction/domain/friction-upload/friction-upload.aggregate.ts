import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { FrictionMember } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";

export interface FrictionUploadProps extends FrictionMember {
  offset: number;
}

export interface StartedFrictionUpload {
  id: string;
  member: FrictionMember;
  at: Date;
}

export class FrictionUploadAggregate extends Entity<FrictionUploadProps> {
  public static start({
    id,
    member,
    at,
  }: StartedFrictionUpload): FrictionUploadAggregate {
    return new FrictionUploadAggregate({
      id,
      props: { ...member, offset: 0 },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get owner(): string {
    return this.props.owner;
  }

  public get offset(): number {
    return this.props.offset;
  }

  public startOver(at: Date): void {
    this.props.offset = 0;
    this.touch(at);
  }

  public advanceTo(end: number, at: Date): void {
    this.props.offset = end;
    this.touch(at);
  }
}
