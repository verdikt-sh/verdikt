import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  RestoreFailure,
  RestoreKind,
  RestoreStep,
} from "@repo/core/modules/archive/domain/restore-run/restore-run.types";

export interface RestoreRunProps {
  sessionId: string | null;
  kind: RestoreKind;
  base: string | null;
  step: RestoreStep;
  documents: number | null;
  failure: RestoreFailure | null;
}

export interface RestartRestoreRunInput {
  sessionId: string | null;
  at: Date;
  kind: RestoreKind;
  base: string | null;
}

export interface StartRestoreRunInput extends RestartRestoreRunInput {
  taskId: string;
}

export class RestoreRunAggregate extends Entity<RestoreRunProps> {
  public static start({
    taskId,
    sessionId,
    at,
    kind,
    base,
  }: StartRestoreRunInput): RestoreRunAggregate {
    return new RestoreRunAggregate({
      id: taskId,
      props: {
        sessionId,
        kind,
        base,
        step: "worktree",
        documents: null,
        failure: null,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get taskId(): string {
    return this.id;
  }

  public get sessionId(): string | null {
    return this.props.sessionId;
  }

  public get kind(): RestoreKind {
    return this.props.kind;
  }

  public get base(): string | null {
    return this.props.base;
  }

  public get step(): RestoreStep {
    return this.props.step;
  }

  public get documents(): number | null {
    return this.props.documents;
  }

  public get failure(): RestoreFailure | null {
    return this.props.failure;
  }

  public hasFailed(): boolean {
    return this.props.failure !== null;
  }

  public isLive(): boolean {
    return !this.hasFailed();
  }

  public hasWorktreeBack(): boolean {
    return this.props.step === "launch" || this.props.step === "resume";
  }

  public survivesRestart(at: Date): boolean {
    if (this.hasFailed()) {
      return true;
    }
    if (this.hasWorktreeBack()) {
      return false;
    }
    this.fail({ cause: "interrupted", detail: null }, at);
    return true;
  }

  public advance(step: RestoreStep, at: Date): void {
    this.props.step = step;
    this.touch(at);
  }

  public putBack(count: number | null, at: Date): void {
    this.props.documents = count;
    this.touch(at);
  }

  public fail({ cause, detail }: RestoreFailure, at: Date): void {
    this.props.failure = { cause, detail };
    this.touch(at);
  }

  public restart({ sessionId, at, kind, base }: RestartRestoreRunInput): void {
    this.props.sessionId = sessionId;
    this.props.kind = kind;
    this.props.base = base;
    this.props.step = "worktree";
    this.props.documents = null;
    this.props.failure = null;
    this.touch(at);
  }
}
