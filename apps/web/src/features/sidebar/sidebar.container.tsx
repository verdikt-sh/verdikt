import type { TaskRun } from "@repo/sdk";
import {
  useMatchRoute,
  useNavigate,
  useParams,
  useRouter,
  useSearch,
} from "@tanstack/react-router";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";

import { useAgentLaunchBlock } from "~/api/claude-code.queries";
import { useUnreadCommentsByTask } from "~/api/comment.queries";
import { useTaskRuns, useWorkflowPhasesOf } from "~/api/flow.queries";
import { useNewerRelease } from "~/api/release.queries";
import { useRenameSession } from "~/api/session-title.mutations";
import { useRenameTask } from "~/api/task.mutations";
import { useTaskList } from "~/api/task.queries";
import { useMissingWorktrees } from "~/api/worktree-presence.queries";
import { useMoveTask } from "~/features/sidebar/api/task.mutations";
import { ClaudeCodeMissingNotice } from "~/features/sidebar/components/claude-code-missing-notice";
import { FlowConversations } from "~/features/sidebar/components/flow-conversations";
import { NewerReleaseNotice } from "~/features/sidebar/components/newer-release-notice";
import { SidebarNav } from "~/features/sidebar/components/sidebar-nav";
import { TaskTree } from "~/features/sidebar/components/task-tree";
import {
  heldRowKey,
  phaseRowKey,
  runRowHolding,
  stepRowHolding,
  sessionRowKey,
  stepRowKey,
  taskRowKey,
} from "~/features/sidebar/lib/row-keys";
import { phasesShown, withPhaseRows } from "~/features/sidebar/lib/run-rows";
import {
  targetOf,
  taskIsOpen,
  toTreeRows,
  type TreeMove,
  type TreeRow,
} from "~/features/sidebar/lib/tree-rows";
import {
  expandedRowsNow,
  foldedRowsNow,
  useExpandedRows,
  useFoldedRows,
  useRenamingRow,
  useRowMenu,
  useSelectedRow,
  useSidebarActions,
} from "~/features/sidebar/stores/sidebar";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { type FlowSubject, useFlowEntries } from "~/hooks/use-flow-entries";
import { useMoveToOrganisation } from "~/hooks/use-move-to-organisation";
import { useRunRowAction } from "~/hooks/use-row-actions";
import { openSessionAgain } from "~/hooks/use-session-statuses";
import { useShownFlowConversation } from "~/hooks/use-shown-flow-conversation";
import { useOwnTaskId } from "~/hooks/use-task-on-screen";
import { inSpace } from "~/lib/in-space";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { MESSAGES } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";
import { type RowTarget, rowActions, rowContextOf } from "~/lib/row-actions";
import { askWake, keepWakeOf } from "~/lib/session-wake";
import { focusTerminalOf } from "~/lib/terminal-focus";

type OpenPlace = {
  taskId: string | null;
  sessionId: string | null;
  phase: number | null;
  step: { runId: string; seq: number } | null;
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

function flowSubjectOf(target: RowTarget | null): FlowSubject | null {
  if (target === null) {
    return null;
  }
  return {
    taskId: target.task.id,
    sessionId: target.kind === "session" ? target.session.id : null,
  };
}

function openRowOf({ taskId, sessionId, phase, step, newSession }: OpenPlace) {
  if (taskId === null) return null;
  if (sessionId !== null && phase !== null) {
    return phaseRowKey({ taskId, sessionId, index: phase });
  }
  if (sessionId !== null) return sessionRowKey(taskId, sessionId);
  if (step !== null) return stepRowKey({ taskId, ...step });
  return newSession ? null : taskRowKey(taskId);
}

function taskToUnfoldOf({ taskId, sessionId, step, newSession }: OpenPlace) {
  return taskId !== null && (sessionId !== null || step !== null || newSession)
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
  shown: {
    expanded: ReadonlySet<string>;
    folded: ReadonlySet<string>;
    runs: readonly TaskRun[];
  },
): TreeMove {
  const openRow = openRowOf(place);
  const task = taskToUnfoldOf(place);
  const run = runRowHolding(shown.runs, openRow);
  const step = stepRowHolding(shown.runs, openRow);
  const holder = openRow === null ? null : heldRowKey(openRow);
  const selected =
    openRow !== null &&
    task !== null &&
    place.taskId !== null &&
    !taskIsOpen(place.taskId, shown)
      ? task
      : run !== null && shown.folded.has(run)
        ? run
        : step !== null && shown.folded.has(step)
          ? step
          : holder !== null && shown.folded.has(holder)
            ? holder
            : openRow;
  return { selected, expand: null, collapse: null };
}

function useSelectedSessionKeptAwake(selected: TreeRow | undefined): void {
  const conversation = useShownFlowConversation();
  const sessionId =
    selected?.kind === "session"
      ? selected.session.id
      : (conversation?.sessionId ?? null);
  useEffect(() => {
    keepWakeOf(sessionId);
  }, [sessionId]);
}

export function SidebarContainer({ footer }: SidebarContainerProps) {
  const taskList = useTaskList();
  const missing = useMissingWorktrees();
  const space = useShownSpace().current;
  const tasks = taskList.data?.tasks.filter((task) => inSpace(task, space));
  const moveTask = useMoveTask();
  const renameSession = useRenameSession();
  const renameTask = useRenameTask();
  const renaming = useRenamingRow();
  const expanded = useExpandedRows();
  const folded = useFoldedRows();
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
  const openRunId = useParams({
    strict: false,
    select: (params) => params.runId ?? null,
  });
  const openSeq = useParams({
    strict: false,
    select: (params) => params.seq ?? null,
  });
  const openPhase = useSearch({
    strict: false,
    select: (search) => search.phase ?? null,
  });
  const openStep =
    openRunId === null || openSeq === null
      ? null
      : { runId: openRunId, seq: Number(openSeq) };
  const openPlace: OpenPlace = {
    taskId: openTaskId,
    sessionId: openSessionId,
    phase: openPhase,
    step: openStep,
    newSession: onNewSession,
  };
  const runs = useTaskRuns(tasks?.map(({ id }) => id) ?? []);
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
  const stepRows =
    tasks === undefined
      ? []
      : toTreeRows(tasks, {
          expanded,
          folded,
          missing,
          runs,
          open: openRowOf(openPlace),
        });
  const phasesOf = useWorkflowPhasesOf(phasesShown(stepRows));
  const rows = withPhaseRows(stepRows, phasesOf);

  const reselectOpenRow = useEffectEvent(() => {
    actions.navigate(
      reselectionOf(openPlace, {
        expanded: expandedRowsNow(),
        folded: foldedRowsNow(),
        runs,
      }),
    );
  });

  const unfoldRunOf = useEffectEvent((openRow: string | null) => {
    for (const row of [
      runRowHolding(runs, openRow),
      stepRowHolding(runs, openRow),
      openRow === null ? null : heldRowKey(openRow),
    ]) {
      if (row !== null && foldedRowsNow().has(row)) {
        actions.navigate({ selected: openRow, expand: row, collapse: null });
      }
    }
  });

  useEffect(() => {
    const place = {
      taskId: openTaskId,
      sessionId: openSessionId,
      phase: openPhase,
      step:
        openRunId === null ? null : { runId: openRunId, seq: Number(openSeq) },
      newSession: onNewSession,
    };
    actions.navigate(selectionOf(place));
    unfoldRunOf(openRowOf(place));
  }, [
    openTaskId,
    openSessionId,
    openPhase,
    openRunId,
    openSeq,
    onNewSession,
    actions,
  ]);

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
  const flowEntries = useFlowEntries(flowSubjectOf(menuTarget), runs);

  const markUnread = (key: string): void => {
    const target = targetAt(key);
    if (target !== null) runRowAction(target, "mark-unread");
  };

  useSelectedSessionKeptAwake(rows.find((row) => row.key === selected));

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
          onPhaseOpen={({ phase, ...params }) => {
            void navigate({
              to: "/tasks/$taskId/sessions/$sessionId",
              params,
              search: { phase },
            });
          }}
          onStepOpen={({ taskId, runId, seq }) => {
            void navigate({
              to: "/tasks/$taskId/runs/$runId/steps/$seq",
              params: { taskId, runId, seq: String(seq) },
            });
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
          flowEntries={flowEntries.entries}
          onFlowEntry={flowEntries.run}
        />
      )}
      <div className="mt-auto flex shrink-0 flex-col">
        {newerRelease !== null && <NewerReleaseNotice release={newerRelease} />}
        {agentLaunchBlock !== null && <ClaudeCodeMissingNotice />}
        <FlowConversations />
        {footer}
      </div>
    </>
  );
}
