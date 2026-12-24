import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  ActivityFlow,
  TaskActivity,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";

export interface ActivitySharing {
  orgId: string;
  owner: string;
  visibility: string;
}

export interface ActivityRecord extends ActivitySharing {
  shared: TaskActivity;
}

export interface TaskActivityProps extends ActivityRecord {
  deletedAt: Date | null;
}

export interface RecordTaskActivityInput extends ActivityRecord {
  taskId: string;
  at: Date;
}

function sameFlow(left: ActivityFlow | null, right: ActivityFlow | null) {
  if (left === null || right === null) {
    return left === right;
  }
  return (
    left.name === right.name &&
    left.personal === right.personal &&
    left.status === right.status &&
    left.step === right.step &&
    left.round === right.round &&
    left.index === right.index &&
    left.count === right.count &&
    left.paused === right.paused
  );
}

export function sameActivity(left: TaskActivity, right: TaskActivity): boolean {
  return (
    sameFlow(left.flow, right.flow) &&
    left.sessions === right.sessions &&
    left.working === right.working &&
    left.needsInput === right.needsInput &&
    left.failed === right.failed &&
    left.unread === right.unread
  );
}

export class TaskActivityAggregate extends Entity<TaskActivityProps> {
  public static record(input: RecordTaskActivityInput): TaskActivityAggregate {
    return new TaskActivityAggregate({
      id: input.taskId,
      props: {
        orgId: input.orgId,
        owner: input.owner,
        visibility: input.visibility,
        shared: input.shared,
        deletedAt: null,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get owner(): string {
    return this.props.owner;
  }

  public get visibility(): string {
    return this.props.visibility;
  }

  public get shared(): TaskActivity {
    return this.props.shared;
  }

  public get deletedAt(): Date | null {
    return this.props.deletedAt;
  }

  public update(
    { orgId, owner, visibility, shared }: ActivityRecord,
    at: Date,
  ): boolean {
    const unchanged =
      this.props.deletedAt === null &&
      this.props.orgId === orgId &&
      this.props.owner === owner &&
      this.props.visibility === visibility &&
      sameActivity(this.props.shared, shared);
    if (unchanged) {
      return false;
    }
    this.props.orgId = orgId;
    this.props.owner = owner;
    this.props.visibility = visibility;
    this.props.shared = shared;
    this.props.deletedAt = null;
    this.touch(at);
    return true;
  }

  public delete(at: Date): boolean {
    if (this.props.deletedAt !== null) {
      return false;
    }
    this.props.deletedAt = at;
    this.touch(at);
    return true;
  }
}
