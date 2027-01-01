import { Entity } from "@repo/core/libs/ddd/entity.base";

export interface SkillUseUploadProps {
  offset: number;
}

export interface StartSkillUseUploadInput {
  orgId: string;
  at: Date;
}

export class SkillUseUploadAggregate extends Entity<SkillUseUploadProps> {
  public static start(
    input: StartSkillUseUploadInput,
  ): SkillUseUploadAggregate {
    return new SkillUseUploadAggregate({
      id: input.orgId,
      props: { offset: 0 },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get orgId(): string {
    return this.id;
  }

  public get offset(): number {
    return this.props.offset;
  }

  public startOver(at: Date): void {
    this.props.offset = 0;
    this.touch(at);
  }

  public advance(offset: number, at: Date): void {
    if (offset <= this.props.offset) {
      return;
    }
    this.props.offset = offset;
    this.touch(at);
  }
}
