import { exceptionCodeOf } from "@repo/sdk/electron-client";

import { useCommentReads } from "~/api/comment-reads.mutations";
import { useMarkSessionUnread } from "~/api/session-status.mutations";
import { useTurnSession } from "~/api/session.mutations";
import { usePinTask } from "~/api/task.mutations";
import { useRequestArchive } from "~/hooks/use-archive";
import { useOpenInDefault } from "~/hooks/use-open-in-task";
import { usePutDown } from "~/hooks/use-put-down";
import { useTurnTaskWithNotice } from "~/hooks/use-turn-task";
import { copyBranch } from "~/lib/copy-branch";
import { readsOff } from "~/lib/missing-worktree";
import { notify, notifySaveRefused } from "~/lib/notify";
import {
  type RowActionId,
  type RowContext,
  rowActions,
  type RowTarget,
  sessionToMark,
} from "~/lib/row-actions";

type RunRowActionOptions<Renamed> = {
  context: RowContext;
  onRename: (target: RowTarget) => Renamed;
};

type RowActionRun<Renamed> =
  | { kind: "refused" }
  | { kind: "ran" }
  | { kind: "renamed"; renamed: Renamed };

export type RunRowAction<Renamed> = (
  target: RowTarget,
  action: RowActionId,
) => RowActionRun<Renamed>;

export function useRunRowAction<Renamed>({
  context,
  onRename,
}: RunRowActionOptions<Renamed>): RunRowAction<Renamed> {
  const turnTask = useTurnTaskWithNotice();
  const turnSession = useTurnSession();
  const pinTask = usePinTask();
  const markSessionUnread = useMarkSessionUnread();
  const openDefault = useOpenInDefault();
  const requestArchive = useRequestArchive();
  const putDown = usePutDown();
  const { markAllRead } = useCommentReads();

  const turn = (target: RowTarget): void => {
    if (target.kind === "task") {
      turnTask({
        taskId: target.task.id,
        state: readsOff(target.task, context.runningOf(target.task.id))
          ? "on"
          : "off",
      });
      return;
    }
    const state = target.session.state === "off" ? "on" : "off";
    turnSession.mutate(
      { taskId: target.task.id, sessionId: target.session.id, state },
      {
        onError: (error) => {
          if (state === "off") {
            notifySaveRefused();
            return;
          }
          notify(exceptionCodeOf(error) ?? "SESSION.NOT_RESUMED");
        },
      },
    );
  };

  const pin = (target: RowTarget): void => {
    if (target.kind !== "task") return;
    pinTask.mutate(
      { taskId: target.task.id, pinned: !target.task.pinned },
      {
        onError: () => {
          notifySaveRefused();
        },
      },
    );
  };

  const markUnread = (target: RowTarget): void => {
    const session = sessionToMark(target, context);
    if (session === null) return;
    markSessionUnread.mutate(
      { sessionId: session.id },
      {
        onError: () => {
          notifySaveRefused();
        },
      },
    );
  };

  const run = (
    target: RowTarget,
    action: Exclude<RowActionId, "rename">,
  ): void => {
    switch (action) {
      case "open-in":
        void openDefault(target.task.id, "editor");
        return;
      case "open-in-finder":
        void openDefault(target.task.id, "finder");
        return;
      case "copy-branch":
        if (target.task.branch !== null) void copyBranch(target.task.branch);
        return;
      case "turn":
        turn(target);
        return;
      case "turn-off":
        turnTask({ taskId: target.task.id, state: "off" });
        return;
      case "pin":
        pin(target);
        return;
      case "mark-unread":
        markUnread(target);
        return;
      case "mark-comments-read":
        markAllRead({ taskId: target.task.id, path: null });
        return;
      case "archive":
        requestArchive(target);
        return;
      case "put-down":
        if (target.kind === "task") putDown(target.task);
        return;
    }
  };

  return (target, id) => {
    const action = rowActions(target, context).find(
      (candidate) => candidate.id === id,
    );
    if (action === undefined || action.disabled) return { kind: "refused" };
    if (id === "rename") return { kind: "renamed", renamed: onRename(target) };
    run(target, id);
    return { kind: "ran" };
  };
}
