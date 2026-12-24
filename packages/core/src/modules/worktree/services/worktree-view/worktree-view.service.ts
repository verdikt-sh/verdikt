import { Injectable } from "@nestjs/common";
import type {
  WorktreeAggregate,
  WorktreeFailure,
  WorktreeKind,
  WorktreeStatus,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";

export interface WorktreeView {
  kind: WorktreeKind;
  status: WorktreeStatus;
  path: string | null;
  branch: string | null;
  failure: WorktreeFailure | null;
}

export const BEING_MADE: WorktreeView = {
  kind: "worktree",
  status: "creating",
  path: null,
  branch: null,
  failure: null,
};
export const NEVER_STARTED: WorktreeView = {
  kind: "worktree",
  status: "failed",
  path: null,
  branch: null,
  failure: "never-made",
};
export const CUT_BEFORE_MAKING: WorktreeView = {
  ...NEVER_STARTED,
  failure: "interrupted",
};
export const LEFT_WITHOUT_CHECKOUT: WorktreeView = {
  ...NEVER_STARTED,
  kind: "checkout",
  failure: "interrupted",
};
export const NOT_WRITTEN_DOWN: WorktreeView = {
  kind: "worktree",
  status: "failed",
  path: null,
  branch: null,
  failure: "unknown",
};

@Injectable()
export class WorktreeViewService {
  public failureIn(view: WorktreeView): WorktreeFailure | null {
    return view.status === "failed"
      ? (view.failure ?? NOT_WRITTEN_DOWN.failure)
      : null;
  }

  public viewOf(worktree: WorktreeAggregate): WorktreeView {
    const ready = worktree.isReady();
    return {
      kind: worktree.kind,
      status: worktree.status,
      path: ready ? worktree.path : null,
      branch: ready ? worktree.branch : null,
      failure: worktree.failure,
    };
  }
}
