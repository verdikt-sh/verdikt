import {
  useMatchRoute,
  useNavigate,
  useParams,
  useRouter,
} from "@tanstack/react-router";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";

import { useAgentLaunchBlock } from "~/api/claude-code.queries";
import { useUnreadCommentsByTask } from "~/api/comment.queries";
import { useNewerRelease } from "~/api/release.queries";
import { useRenameSession } from "~/api/session-title.mutations";
import { useRenameTask } from "~/api/task.mutations";
import { useTaskList } from "~/api/task.queries";
import { useMissingWorktrees } from "~/api/worktree-presence.queries";
import { useMoveTask } from "~/features/sidebar/api/task.mutations";
import { ClaudeCodeMissingNotice } from "~/features/sidebar/components/claude-code-missing-notice";
import { NewerReleaseNotice } from "~/features/sidebar/components/newer-release-notice";
import { SidebarNav } from "~/features/sidebar/components/sidebar-nav";
import { TaskTree } from "~/features/sidebar/components/task-tree";
import {
  sessionRowKey,
  targetOf,
  taskRowKey,
  toTreeRows,
  type TreeMove,
} from "~/features/sidebar/lib/tree-rows";
import {
  expandedRowsNow,
  useExpandedRows,
  useRenamingRow,
  useRowMenu,
  useSelectedRow,
  useSidebarActions,
} from "~/features/sidebar/stores/sidebar";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useMoveToOrganisation } from "~/hooks/use-move-to-organisation";
import { useRunRowAction } from "~/hooks/use-row-actions";
import { openSessionAgain } from "~/hooks/use-session-statuses";
import { useOwnTaskId } from "~/hooks/use-task-on-screen";
import { useTaskReadings } from "~/hooks/use-task-running";
import { inSpace } from "~/lib/in-space";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { MESSAGES } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";
import { rowActions, rowContextOf } from "~/lib/row-actions";
import { askWake, keepWakeOf } from "~/lib/session-wake";
import { focusTerminalOf } from "~/lib/terminal-focus";

type OpenPlace = {
  taskId: string | null;
  sessionId: string | null;
  newSession: boolean;
};

type SidebarContainerProps = { footer: ReactNode };

const RowMenu = loadedComponent(
  loadedCode(
    () =>
      import("~/features/sidebar/components/row-menu").then(
        (module) => module.RowMenu,
      ),
    "row menu",
  ),
);

function openRowOf({ taskId, sessionId, newSession }: OpenPlace) {
  if (taskId === null) return null;
  if (sessionId !== null) return sessionRowKey(taskId, sessionId);
  return newSession ? null : taskRowKey(taskId);
}

function taskToUnfoldOf({ taskId, sessionId, newSession }: OpenPlace) {
  return taskId !== null && (sessionId !== null || newSession)
    ? taskRowKey(taskId)
    : null;
}

function selectionOf(place: OpenPlace): TreeMove {
  return {
    selected: openRowOf(place),
    expand: taskToUnfoldOf(place),
    collapse: null,
  };
}

function reselectionOf(
  place: OpenPlace,
  expanded: ReadonlySet<string>,
): TreeMove {
  const openRow = openRowOf(place);
  const task = taskToUnfoldOf(place);
  const hidden = openRow !== null && task !== null && !expanded.has(task);
  return { selected: hidden ? task : openRow, expand: null, collapse: null };
}

export function SidebarContainer({ footer }: SidebarContainerProps) {
  const taskList = useTaskList();
  const missing = useMissingWorktrees();
  const readings = useTaskReadings();
  const space = useShownSpace().current;
  const tasks = taskList.data?.tasks.filter((task) => inSpace(task, space));
  const moveTask = useMoveTask();
  const renameSession = useRenameSession();
  const renameTask = useRenameTask();
  const renaming = useRenamingRow();
  const expanded = useExpandedRows();
  const selected = useSelectedRow();
  const menu = useRowMenu();
  const actions = useSidebarActions();
  const [menuAsked, setMenuAsked] = useState(false);
  const agentLaunchBlock = useAgentLaunchBlock();
  const newerRelease = useNewerRelease();
  const navigate = useNavigate();
  const matchRoute = useMatchRoute();
  const onTaskView = matchRoute({ to: "/tasks/$taskId" }) !== false;
  const onNewSession =
    matchRoute({ to: "/tasks/$taskId/new-session" }) !== false;
  const openTaskId = useOwnTaskId();
  const openSessionId = useParams({
    strict: false,
    select: (params) => params.sessionId ?? null,
  });
  const router = useRouter();
  const unreadByTask = useUnreadCommentsByTask();
  const rowContext = rowContextOf(
    {
      surface: "row-menu",
      shownSessionId: openSessionId,
      openIn: null,
      unreadCommentsOf: (taskId) => unreadByTask.get(taskId) ?? 0,
    },
    agentLaunchBlock,
  );
  const runRowAction = useRunRowAction({
    context: rowContext,
    onRename: (target) => {
      actions.startRenaming(
        target.kind === "task"
          ? taskRowKey(target.task.id)
          : sessionRowKey(target.task.id, target.session.id),
      );
    },
  });
  const rows =
    tasks === undefined
      ? []
      : toTreeRows(tasks, {
          expanded,
          missing,
          readings,
        });

  const reselectOpenRow = useEffectEvent(() => {
    actions.navigate(
      reselectionOf(
        {
          taskId: openTaskId,
          sessionId: openSessionId,
          newSession: onNewSession,
        },
        expandedRowsNow(),
      ),
    );
  });

  useEffect(() => {
    actions.navigate(
      selectionOf({
        taskId: openTaskId,
        sessionId: openSessionId,
        newSession: onNewSession,
      }),
    );
  }, [openTaskId, openSessionId, onNewSession, actions]);

  useEffect(
    () =>
      router.subscribe("onResolved", () => {
        reselectOpenRow();
      }),
    [router],
  );

  const targetAt = (key: string) =>
    tasks === undefined ? null : targetOf(tasks, key);
  const menuTarget = menu === null ? null : targetAt(menu.key);
  const moves = useMoveToOrganisation();

  const markUnread = (key: string): void => {
    const target = targetAt(key);
    if (target !== null) runRowAction(target, "mark-unread");
  };

  const selectedRow = rows.find((row) => row.key === selected);
  const selectedSessionId =
    selectedRow?.kind === "session" ? selectedRow.session.id : null;

  useEffect(() => {
    keepWakeOf(selectedSessionId);
  }, [selectedSessionId]);

  return (
    <>
      <SidebarNav
        newTaskDisabledReason={agentLaunchBlock}
        showBoard={space !== null}
      />
      {rows.length > 0 ? (
        <TaskTree
          rows={rows}
          selected={selected}
          newSessionDisabledReason={agentLaunchBlock}
          renaming={renaming}
          menu={menu?.key ?? null}
          onNavigate={actions.navigate}
          onRenameStart={actions.startRenaming}
          onRenameEnd={actions.stopRenaming}
          onSessionFocus={focusTerminalOf}
          onSessionOpenAgain={openSessionAgain}
          onSessionWake={({ sessionId }) => {
            askWake(sessionId);
          }}
          onSessionOpen={(place) => {
            void navigate({
              to: "/tasks/$taskId/sessions/$sessionId",
              params: place,
            });
            askWake(place.sessionId);
          }}
          onRename={(rename) => {
            renameSession.mutate(rename, {
              onError: (error) => {
                notifySaveRefused(error);
              },
            });
          }}
          onTaskRename={(rename) => {
            renameTask.mutate(rename, {
              onError: (error) => {
                notifySaveRefused(error);
              },
            });
          }}
          onMarkUnread={markUnread}
          onMenu={(point) => {
            const target = targetAt(point.key);
            if (target === null || rowActions(target, rowContext).length === 0)
              return;
            setMenuAsked(true);
            actions.openMenu(point);
          }}
          onOpen={(taskId) => {
            void navigate({
              to: "/tasks/$taskId",
              params: { taskId },
              replace: onTaskView,
            });
          }}
          onMove={(move) => {
            moveTask.mutate(move, {
              onError: (error) => {
                notifySaveRefused(error);
              },
            });
          }}
        />
      ) : (
        taskList.isError && (
          <p className="px-4 py-2 text-body-muted">
            {MESSAGES["TASKS.NOT_LOADED"].text}
          </p>
        )
      )}
      {menuAsked && (
        <RowMenu
          menu={menu}
          target={menuTarget}
          actions={
            menuTarget === null ? [] : rowActions(menuTarget, rowContext)
          }
          onRun={runRowAction}
          onClose={actions.closeMenu}
          moveTargets={
            menuTarget === null ? [] : moves.targetsOf(menuTarget.task)
          }
          onMoveToOrganisation={(task, target) => {
            moves.move(task.id, target);
          }}
        />
      )}
      <div className="mt-auto flex shrink-0 flex-col">
        {newerRelease !== null && <NewerReleaseNotice release={newerRelease} />}
        {agentLaunchBlock !== null && <ClaudeCodeMissingNotice />}
        {footer}
      </div>
    </>
  );
}
