import { Entity } from "@repo/core/libs/ddd/entity.base";

export type MemberTaskState = "on" | "off" | "archived" | "gone";

export interface PickedUpTaskProps {
  orgId: string;
  memberId: string;
  memberName: string;
  title: string;
  repoName: string;
  taskFolder: string | null;
  memberTaskState: MemberTaskState;
  putDownAt: Date | null;
}

export interface PickUpTaskInput extends Omit<PickedUpTaskProps, "putDownAt"> {
  taskId: string;
  at: Date;
}

export interface PickUpAgainInput {
  title: string;
  memberName: string;
  taskFolder: string | null;
  memberTaskState: MemberTaskState;
}

export class PickedUpTaskAggregate extends Entity<PickedUpTaskProps> {
  public static pickUp({
    taskId,
    at,
    ...props
  }: PickUpTaskInput): PickedUpTaskAggregate {
    return new PickedUpTaskAggregate({
      id: taskId,
      props: { ...props, putDownAt: null },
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

  public get taskFolder(): string | null {
    return this.props.taskFolder;
  }

  public get memberTaskState(): MemberTaskState {
    return this.props.memberTaskState;
  }

  public get putDownAt(): Date | null {
    return this.props.putDownAt;
  }

  public isPutDown(): boolean {
    return this.props.putDownAt !== null;
  }

  public hasEnded(): boolean {
    return (
      this.props.memberTaskState === "archived" ||
      this.props.memberTaskState === "gone"
    );
  }

  public followMemberTask(state: MemberTaskState): boolean {
    if (state === this.props.memberTaskState) {
      return false;
    }
    this.props.memberTaskState = state;
    return true;
  }

  public retitle(title: string): boolean {
    if (title === this.props.title) {
      return false;
    }
    this.props.title = title;
    return true;
  }

  public followFolder(taskFolder: string | null): boolean {
    if (taskFolder === null || taskFolder === this.props.taskFolder) {
      return false;
    }
    this.props.taskFolder = taskFolder;
    return true;
  }

  public putDown(at: Date): boolean {
    if (this.isPutDown()) {
      return false;
    }
    this.props.putDownAt = at;
    return true;
  }

  public pickUpAgain({
    title,
    memberName,
    taskFolder,
    memberTaskState,
  }: PickUpAgainInput): boolean {
    if (!this.isPutDown()) {
      return false;
    }
    this.props.putDownAt = null;
    this.props.title = title;
    this.props.memberName = memberName;
    this.props.memberTaskState = memberTaskState;
    this.followFolder(taskFolder);
    return true;
  }
}
