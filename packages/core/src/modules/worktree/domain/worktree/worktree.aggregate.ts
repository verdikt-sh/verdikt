import { Entity } from "@repo/core/libs/ddd/entity.base";

export const WORKTREE_FAILURES = [
  "repo-missing",
  "base-missing",
  "branch-unavailable",
  "path-taken",
  "timed-out",
  "git-missing",
  "git-too-old",
  "interrupted",
  "never-made",
  "unknown",
] as const;

export type WorktreeFailure = (typeof WORKTREE_FAILURES)[number];

export type WorktreeStatus = "creating" | "ready" | "failed";

export type WorktreeKind = "worktree" | "checkout";

export interface WorktreeProps {
  repoId: string | null;
  path: string;
  branch: string;
  status: WorktreeStatus;
  kind: WorktreeKind;
  failure: WorktreeFailure | null;
}

export interface StartWorktreeInput {
  taskId: string;
  repoId: string;
  path: string;
  branch: string;
  at: Date;
}

export interface CheckoutInput extends Omit<StartWorktreeInput, "repoId"> {
  repoId: string | null;
}

export function isWorktreeFailure(value: string): value is WorktreeFailure {
  return WORKTREE_FAILURES.some((failure) => failure === value);
}

export class WorktreeAggregate extends Entity<WorktreeProps> {
  public static start(input: StartWorktreeInput): WorktreeAggregate {
    return new WorktreeAggregate({
      id: input.taskId,
      props: {
        repoId: input.repoId,
        path: input.path,
        branch: input.branch,
        status: "creating",
        kind: "worktree",
        failure: null,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public static onCheckout(input: CheckoutInput): WorktreeAggregate {
    return new WorktreeAggregate({
      id: input.taskId,
      props: {
        repoId: input.repoId,
        path: input.path,
        branch: input.branch,
        status: "ready",
        kind: "checkout",
        failure: null,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get taskId(): string {
    return this.id;
  }

  public get repoId(): string | null {
    return this.props.repoId;
  }

  public get path(): string {
    return this.props.path;
  }

  public get branch(): string {
    return this.props.branch;
  }

  public get status(): WorktreeStatus {
    return this.props.status;
  }

  public get failure(): WorktreeFailure | null {
    return this.props.failure;
  }

  public get kind(): WorktreeKind {
    return this.props.kind;
  }

  public ownsFolder(): boolean {
    return this.isReady() && this.props.kind === "worktree";
  }

  public isCreating(): boolean {
    return this.props.status === "creating";
  }

  public isReady(): boolean {
    return this.props.status === "ready";
  }

  public ready(at: Date): void {
    if (!this.isCreating()) {
      return;
    }
    this.props.status = "ready";
    this.touch(at);
  }

  public fail(failure: WorktreeFailure, at: Date): void {
    if (!this.isCreating()) {
      return;
    }
    this.props.status = "failed";
    this.props.failure = failure;
    this.touch(at);
  }
}
