import type { RestoreRun } from "@repo/sdk";
import { expect, it } from "vitest";

import {
  asksAgain,
  isMissing,
  type MissingPresence,
  replayedBranch,
  restoreChoiceOf,
  showsOff,
} from "~/lib/missing-worktree";

function missing(branch: MissingPresence["branch"]): MissingPresence {
  return {
    kind: "missing",
    shown: "~/Verdikt/worktrees/platform/fix-the-login",
    branch,
  };
}

it("restores the worktree from its branch when the branch is kept", () => {
  expect(
    restoreChoiceOf(
      missing({ name: "verdikt/fix-the-login", state: "kept", base: "main" }),
    ),
  ).toEqual({
    branch: "kept",
    label: "Restore",
    hint: "Restore the worktree",
  });
});

it("offers a new worktree on the base when the branch is gone", () => {
  expect(
    restoreChoiceOf(
      missing({ name: "verdikt/fix-the-login", state: "gone", base: "main" }),
    ),
  ).toEqual({
    branch: "new-from-base",
    label: "New worktree on main",
    hint: "New worktree on main",
  });
});

it("names HEAD when the branch is gone and the repository has no base", () => {
  expect(
    restoreChoiceOf(
      missing({ name: "verdikt/fix-the-login", state: "gone", base: null }),
    ),
  ).toEqual({
    branch: "new-from-base",
    label: "New worktree on HEAD",
    hint: "New worktree on HEAD",
  });
});

it("restores from the branch when Verdikt could not read it", () => {
  const restore = {
    branch: "kept",
    label: "Restore",
    hint: "Restore the worktree",
  };
  expect(
    restoreChoiceOf(
      missing({ name: "verdikt/fix-the-login", state: "unknown", base: null }),
    ),
  ).toEqual(restore);
  expect(restoreChoiceOf(missing(null))).toEqual(restore);
});

it("calls a worktree missing only once the host said so", () => {
  expect(isMissing(missing(null))).toBe(true);
  expect(isMissing({ kind: "present", shown: null, branch: null })).toBe(false);
  expect(isMissing(undefined)).toBe(false);
});

it("shows a task off when it is off or its worktree is missing", () => {
  expect(showsOff({ state: "off" }, false)).toBe(true);
  expect(showsOff({ state: "on" }, true)).toBe(true);
  expect(showsOff({ state: "on" }, false)).toBe(false);
});

function failed(
  kind: RestoreRun["kind"],
  cause: NonNullable<RestoreRun["failure"]>["cause"],
): Pick<RestoreRun, "kind" | "failure"> {
  return { kind, failure: { cause, detail: null } };
}

it("asks again when the branch went missing under a restore from it", () => {
  expect(asksAgain(failed("worktree", "branch-missing"))).toBe(true);
});

it("asks again when git refused the branch of a new worktree", () => {
  expect(asksAgain(failed("new-worktree", "branch-unavailable"))).toBe(true);
});

it("does not ask again for any other failure, a run going on, or a task", () => {
  expect(asksAgain(failed("worktree", "branch-elsewhere"))).toBe(false);
  expect(asksAgain(failed("new-worktree", "branch-missing"))).toBe(false);
  expect(asksAgain(failed("task", "branch-missing"))).toBe(false);
  expect(asksAgain({ kind: "worktree", failure: null })).toBe(false);
});

it("replays a restore with the branch it started from", () => {
  expect(replayedBranch("task")).toBeNull();
  expect(replayedBranch("worktree")).toBe("kept");
  expect(replayedBranch("new-worktree")).toBe("new-from-base");
});
