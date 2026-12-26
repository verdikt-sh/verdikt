import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  LanePlace,
  LaneWorktreeStatus,
} from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.types";

export interface LaneWorktreeProps {
  taskId: string;
  runId: string;
  parentSeq: number;
  seq: number;
  name: string;
  path: string;
  status: LaneWorktreeStatus;
  failure: string | null;
  state: readonly string[];
}

export interface StartLaneWorktreeInput {
  id: string;
  taskId: string;
  runId: string;
  parentSeq: number;
  seq: number;
  name: string;
  path: string;
  state: readonly string[];
  at: Date;
}

const NOT_REMOVED = "Its worktree could not be removed yet.";
const PUT_AWAY = "Its worktree is put away with its archived task.";

export class LaneWorktreeAggregate extends Entity<LaneWorktreeProps> {
  public static start({
    id,
    at,
    ...place
  }: StartLaneWorktreeInput): LaneWorktreeAggregate {
    return new LaneWorktreeAggregate({
      id,
      props: { ...place, status: "creating", failure: null },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get taskId(): string {
    return this.props.taskId;
  }

  public get runId(): string {
    return this.props.runId;
  }

  public get parentSeq(): number {
    return this.props.parentSeq;
  }

  public get seq(): number {
    return this.props.seq;
  }

  public get name(): string {
    return this.props.name;
  }

  public get path(): string {
    return this.props.path;
  }

  public get status(): LaneWorktreeStatus {
    return this.props.status;
  }

  public get failure(): string | null {
    return this.props.failure;
  }

  public get state(): readonly string[] {
    return this.props.state;
  }

  public hasFolder(): boolean {
    return this.props.status !== "failed" || this.isLeaving();
  }

  public place(): LanePlace {
    return {
      laneId: this.id,
      taskId: this.props.taskId,
      runId: this.props.runId,
      seq: this.props.seq,
      name: this.props.name,
      path: this.props.path,
    };
  }

  public ready(at: Date): void {
    if (this.props.status !== "creating") {
      return;
    }
    this.props.status = "ready";
    this.touch(at);
  }

  public isLeaving(): boolean {
    return this.props.status === "failed" && this.props.failure === NOT_REMOVED;
  }

  public isPutAway(): boolean {
    return this.props.status === "failed" && this.props.failure === PUT_AWAY;
  }

  public putAway(at: Date): void {
    this.props.status = "failed";
    this.props.failure = PUT_AWAY;
    this.touch(at);
  }

  public comesBack(at: Date): void {
    if (this.isPutAway()) {
      this.props.status = "ready";
      this.props.failure = null;
      this.touch(at);
    }
  }

  public leaves(at: Date): void {
    this.props.status = "failed";
    this.props.failure = NOT_REMOVED;
    this.touch(at);
  }

  public fail(reason: string, at: Date): void {
    if (this.props.status !== "creating") {
      return;
    }
    this.props.status = "failed";
    this.props.failure = reason;
    this.touch(at);
  }
}
