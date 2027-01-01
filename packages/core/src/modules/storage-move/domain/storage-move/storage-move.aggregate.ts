import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  MovedKind,
  MoveReason,
  ServerCopyProof,
  StorageMoveState,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";

export const DAY_MS = 86_400_000;

export const MOVE_DELAY_MS = 7 * DAY_MS;

export type AgentFilesLeft = "kept" | "removed";

export interface MovableItem {
  kind: MovedKind;
  itemId: string;
  orgId: string;
  taskId: string;
  name: string;
  bytes: number;
}

export interface StorageMoveProps extends MovableItem {
  state: StorageMoveState;
  reason: MoveReason | null;
  proof: ServerCopyProof | null;
  rolledBackAt: Date | null;
  leavesAt: Date | null;
  movedAt: Date | null;
  toldCopyId: string | null;
  agentFiles: AgentFilesLeft;
  isLost: boolean;
  lookedAt: Date | null;
}

export interface Proven {
  proof: ServerCopyProof;
  rolledBackAt: Date | null;
  at: Date;
}

function isSameTime(one: Date | null, other: Date | null): boolean {
  return one?.getTime() === other?.getTime();
}

export class StorageMoveAggregate extends Entity<StorageMoveProps> {
  public static follow({
    id,
    item,
    at,
  }: {
    id: string;
    item: MovableItem;
    at: Date;
  }): StorageMoveAggregate {
    return new StorageMoveAggregate({
      id,
      props: {
        ...item,
        state: "staying",
        reason: null,
        proof: null,
        rolledBackAt: null,
        leavesAt: null,
        movedAt: null,
        toldCopyId: null,
        agentFiles: "kept",
        isLost: false,
        lookedAt: null,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get kind(): MovedKind {
    return this.props.kind;
  }

  public get itemId(): string {
    return this.props.itemId;
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get taskId(): string {
    return this.props.taskId;
  }

  public get name(): string {
    return this.props.name;
  }

  public get bytes(): number {
    return this.props.bytes;
  }

  public get state(): StorageMoveState {
    return this.props.state;
  }

  public get reason(): MoveReason | null {
    return this.props.reason;
  }

  public get proof(): ServerCopyProof | null {
    return this.props.proof;
  }

  public get rolledBackAt(): Date | null {
    return this.props.rolledBackAt;
  }

  public get leavesAt(): Date | null {
    return this.props.leavesAt;
  }

  public get movedAt(): Date | null {
    return this.props.movedAt;
  }

  public get toldCopyId(): string | null {
    return this.props.toldCopyId;
  }

  public get agentFiles(): AgentFilesLeft {
    return this.props.agentFiles;
  }

  public get isLost(): boolean {
    return this.props.isLost;
  }

  public get lookedAt(): Date | null {
    return this.props.lookedAt;
  }

  public get isMoved(): boolean {
    return this.props.state === "moved";
  }

  public get isMovedAndHeld(): boolean {
    return this.isMoved && !this.props.isLost;
  }

  public get copyIdToTell(): string | null {
    return this.isMoved && this.kind === "conversations"
      ? (this.props.proof?.copyId ?? null)
      : null;
  }

  public get isSettled(): boolean {
    return !this.isMoved && this.props.toldCopyId === null;
  }

  public isDue(at: Date): boolean {
    const { state, leavesAt } = this.props;
    return state === "waiting" && leavesAt !== null && leavesAt <= at;
  }

  public describe({ name, bytes }: Pick<MovableItem, "bytes" | "name">): void {
    this.props.name = name;
    this.props.bytes = bytes;
  }

  public refused(reason: MoveReason, at: Date): void {
    this.props.reason = reason;
    if (this.props.state === "waiting" && reason === "unreachable") {
      this.touch(at);
      return;
    }
    this.forgetProof();
    this.touch(at);
  }

  public proved({ proof, rolledBackAt, at }: Proven): void {
    const { proof: before, leavesAt } = this.props;
    const goesOn =
      this.props.state === "waiting" &&
      before?.copyId === proof.copyId &&
      before.contents === proof.contents &&
      isSameTime(this.props.rolledBackAt, rolledBackAt);
    const latest = at.getTime() + MOVE_DELAY_MS;
    const due = goesOn ? (leavesAt?.getTime() ?? latest) : latest;
    this.props.state = "waiting";
    this.props.reason = null;
    this.props.proof = proof;
    this.props.rolledBackAt = rolledBackAt;
    this.props.leavesAt = new Date(Math.min(due, latest));
    this.touch(at);
  }

  public leave(at: Date): void {
    if (!this.isDue(at)) {
      throw new Error(`the move of ${this.itemId} is not due`);
    }
    this.props.state = "leaving";
    this.touch(at);
  }

  public stayed(reason: MoveReason, at: Date): void {
    this.props.reason = reason;
    if (reason === "unreachable" || reason === "cannot-set-aside") {
      this.props.state = "waiting";
    } else {
      this.forgetProof();
    }
    this.touch(at);
  }

  public left(agentFiles: AgentFilesLeft, at: Date): void {
    if (this.props.state !== "leaving") {
      throw new Error(`the move of ${this.itemId} had not begun`);
    }
    this.props.state = "moved";
    this.props.reason = null;
    this.props.movedAt = at;
    this.props.leavesAt = null;
    this.props.agentFiles = agentFiles;
    this.props.isLost = false;
    this.props.lookedAt = at;
    this.touch(at);
  }

  public takenAway(at: Date): void {
    if (this.props.state !== "waiting" && this.props.state !== "leaving") {
      throw new Error(`the server is not known to hold ${this.itemId}`);
    }
    this.props.state = "moved";
    this.props.reason = null;
    this.props.movedAt = at;
    this.props.leavesAt = null;
    this.props.lookedAt = null;
    this.touch(at);
  }

  public cameBack(at: Date): void {
    this.props.reason = null;
    this.forgetProof();
    this.touch(at);
  }

  public told(copyId: string | null, at: Date): void {
    this.props.toldCopyId = copyId;
    this.touch(at);
  }

  public looked(isLost: boolean, at: Date): void {
    this.props.isLost = isLost;
    this.props.lookedAt = at;
    this.touch(at);
  }

  private forgetProof(): void {
    this.props.state = "staying";
    this.props.proof = null;
    this.props.rolledBackAt = null;
    this.props.leavesAt = null;
    this.props.movedAt = null;
    this.props.isLost = false;
    this.props.agentFiles = "kept";
  }
}
