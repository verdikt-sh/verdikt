import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { TaskState } from "@repo/core/modules/task/domain/task/task.types";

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
  state: TaskState;
}

export interface PickUpTaskInput extends Omit<
  PickedUpTaskProps,
  "putDownAt" | "state"
> {
  taskId: string;
  at: Date;
}

export interface PickUpAgainInput {
  title: string;
  memberName: string;
  taskFolder: string | null;
  memberTaskState: MemberTaskState;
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
      props: { ...props, putDownAt: null, state: "on" },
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

  public get state(): TaskState {
    return this.props.state === "off" || this.isPutDown() || this.hasEnded()
      ? "off"
      : "on";
  }

  public get storedState(): TaskState {
    return this.props.state;
  }

  public turn(state: TaskState, at: Date): boolean {
    if (this.hasEnded() || this.isPutDown() || this.props.state === state) {
      return false;
    }
    this.props.state = state;
    this.touch(at);
    return true;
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

  public followMemberTask(state: MemberTaskState, at: Date): boolean {
    if (state === this.props.memberTaskState) {
      return false;
    }
    this.props.memberTaskState = state;
    if (this.hasEnded()) {
      this.props.state = "off";
    }
    this.touch(at);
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
    this.props.state = "off";
    this.touch(at);
    return true;
  }

  public pickUpAgain({
    title,
    memberName,
    taskFolder,
    memberTaskState,
    at,
  }: PickUpAgainInput): boolean {
    if (!this.isPutDown()) {
      return false;
    }
    this.props.putDownAt = null;
    this.props.state = "on";
    this.props.title = title;
    this.props.memberName = memberName;
    this.props.memberTaskState = memberTaskState;
    this.followFolder(taskFolder);
    this.touch(at);
    return true;
  }
}
