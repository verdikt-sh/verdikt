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
  "unknown",
] as const;

export type WorktreeFailure = (typeof WORKTREE_FAILURES)[number];

export type WorktreeStatus = "creating" | "ready" | "failed";

export const WORKTREE_BASE_FETCHES = ["fetched", "failed"] as const;

export type WorktreeBaseFetch = (typeof WORKTREE_BASE_FETCHES)[number];

export interface WorktreeFetchFailure {
  remote: string;
  lastFetchedAt: Date | null;
}

export interface WorktreeBase {
  ref: string;
  commit: string;
  remote: string | null;
  fetch: WorktreeBaseFetch | null;
  fetchedAt: Date | null;
}

export interface WorktreeRecreatedBase {
  ref: string;
  commit: string;
}

export interface WorktreeProps {
  repoId: string;
  path: string;
  branch: string;
  status: WorktreeStatus;
  failure: WorktreeFailure | null;
  base: WorktreeBase | null;
}

export interface StartWorktreeInput {
  taskId: string;
  repoId: string;
  path: string;
  branch: string;
  base: WorktreeBase | null;
  at: Date;
}

export function isWorktreeFailure(value: string): value is WorktreeFailure {
  return WORKTREE_FAILURES.some((failure) => failure === value);
}

export function isWorktreeBaseFetch(value: string): value is WorktreeBaseFetch {
  return WORKTREE_BASE_FETCHES.some((fetch) => fetch === value);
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
        failure: null,
        base: input.base,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get taskId(): string {
    return this.id;
  }

  public get repoId(): string {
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

  public get base(): WorktreeBase | null {
    return this.props.base;
  }

  public get fetchFailure(): WorktreeFetchFailure | null {
    const { base } = this.props;
    return base?.fetch === "failed" && base.remote !== null
      ? { remote: base.remote, lastFetchedAt: base.fetchedAt }
      : null;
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

  public branchedFrom(commit: string): void {
    if (this.props.base === null) {
      return;
    }
    this.props.base = { ...this.props.base, commit };
  }

  public recreatedFrom({ ref, commit }: WorktreeRecreatedBase, at: Date): void {
    const before = this.props.base;
    if (!this.isReady() || before === null) {
      return;
    }
    this.props.base = {
      ref,
      commit,
      remote: ref === before.ref ? before.remote : null,
      fetch: null,
      fetchedAt: null,
    };
    this.touch(at);
  }
}
