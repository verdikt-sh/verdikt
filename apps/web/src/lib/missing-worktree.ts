import type {
  RestoreFailureCause,
  RestoreRun,
  RestoreWorktreeInput,
  Task,
  WorktreePresence,
} from "@repo/sdk";

import { messageOf } from "~/lib/messages";

export type MissingPresence = WorktreePresence & { kind: "missing" };

export type RestoreChoice = {
  branch: RestoreWorktreeInput["branch"];
  label: string;
  hint: string;
};

const RESTORE_MESSAGE = messageOf("WORKTREE.RESTORE");

const RESTORE: RestoreChoice = {
  branch: "kept",
  label: RESTORE_MESSAGE.text,
  hint: RESTORE_MESSAGE.detail,
};

const NO_BASE = "HEAD";

const ASKS_AGAIN: Record<RestoreRun["kind"], RestoreFailureCause | null> = {
  task: null,
  worktree: "branch-missing",
  "new-worktree": "branch-unavailable",
};

const REPLAYED: Record<
  RestoreRun["kind"],
  RestoreWorktreeInput["branch"] | null
> = {
  task: null,
  worktree: "kept",
  "new-worktree": "new-from-base",
};

export function baseName(base: string | null): string {
  return base ?? NO_BASE;
}

export function isMissing(
  presence: WorktreePresence | undefined,
): presence is MissingPresence {
  return presence?.kind === "missing";
}

export function showsOff(
  task: Pick<Task, "state">,
  worktreeMissing: boolean,
): boolean {
  return task.state === "off" || worktreeMissing;
}

export function restoreChoiceOf({ branch }: MissingPresence): RestoreChoice {
  if (branch?.state !== "gone") {
    return RESTORE;
  }
  const label = messageOf("WORKTREE.NEW_FROM_BASE", {
    base: baseName(branch.base),
  }).text;
  return { branch: "new-from-base", label, hint: label };
}

export function asksAgain({
  kind,
  failure,
}: Pick<RestoreRun, "kind" | "failure">): boolean {
  return failure !== null && failure.cause === ASKS_AGAIN[kind];
}

export function replayedBranch(
  kind: RestoreRun["kind"],
): RestoreWorktreeInput["branch"] | null {
  return REPLAYED[kind];
}
