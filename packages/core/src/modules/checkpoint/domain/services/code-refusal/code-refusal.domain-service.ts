import { Injectable } from "@nestjs/common";
import type {
  SwitchObstacle,
  UnderWay,
} from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";

function underWay(name: string): string {
  return `${name} is under way in this worktree. Finish it or abort it, then start.`;
}

const OPERATIONS: Readonly<Record<UnderWay, string>> = {
  merge: underWay("A merge"),
  rebase: underWay("A rebase"),
  "cherry-pick": underWay("A cherry-pick"),
  revert: underWay("A revert"),
  bisect: underWay("A bisect"),
  conflict: "Files of this worktree are in conflict. Settle them, then start.",
  locked:
    "Git is at work in this worktree, or was cut short. Wait for its end, or delete the index.lock or HEAD.lock file it left in its folder, then start.",
};

const OBSTACLES: Readonly<
  Record<SwitchObstacle["kind"], (paths: string) => string>
> = {
  "in-the-way": (paths) =>
    `Git ignores ${paths}, and the earlier files would replace it. Move it elsewhere, then start again.`,
  "set-aside": (paths) =>
    `Git was told to look away from the changes of ${paths}. Have it look again with git update-index --no-assume-unchanged --no-skip-worktree, then start again.`,
  filtered: (paths) =>
    `A git filter such as Git LFS writes ${paths}, which changed since, and Verdikt runs no filter. Put it back by hand, then start again.`,
  nested: (paths) =>
    `The repository nested in ${paths} changed since, and Verdikt never moves the commits of a submodule. Put it back by hand, then start again.`,
};

const SHOWN_PATHS = 3;

function listed(paths: readonly string[]): string {
  const shown = paths.slice(0, SHOWN_PATHS).map((path) => `./${path}`);
  const more = paths.length - shown.length;
  return more > 0
    ? `${shown.join(", ")} and ${String(more)} more`
    : shown.join(", ");
}

@Injectable()
export class CodeRefusalDomainService {
  public ofOperation(operation: UnderWay): string {
    return OPERATIONS[operation];
  }

  public ofObstacle({ kind, paths }: SwitchObstacle): string {
    return OBSTACLES[kind](listed(paths));
  }
}
