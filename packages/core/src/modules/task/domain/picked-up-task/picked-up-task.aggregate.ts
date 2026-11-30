import { Entity } from "@repo/core/libs/ddd/entity.base";

export interface PickedUpTaskProps {
  orgId: string;
  memberId: string;
  memberName: string;
  title: string;
  repoName: string;
}

export interface PickUpTaskInput extends PickedUpTaskProps {
  taskId: string;
  at: Date;
}

export class PickedUpTaskAggregate extends Entity<PickedUpTaskProps> {
  public static pickUp({
    taskId,
    at,
    ...props
  }: PickUpTaskInput): PickedUpTaskAggregate {
    return new PickedUpTaskAggregate({
      id: taskId,
      props,
      createdAt: at,
      updatedAt: at,
    });
  }

  public get taskId(): string {
    return this.id;
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get memberId(): string {
    return this.props.memberId;
  }

  public get memberName(): string {
    return this.props.memberName;
  }

  public get title(): string {
    return this.props.title;
  }

  public get repoName(): string {
    return this.props.repoName;
  }

  public retitle(title: string): boolean {
    if (title === this.props.title) {
      return false;
    }
    this.props.title = title;
    return true;
  }
}
