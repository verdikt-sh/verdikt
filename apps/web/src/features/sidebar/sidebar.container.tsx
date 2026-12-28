import {
  useMatchRoute,
  useNavigate,
  useParams,
  useRouter,
  useSearch,
} from "@tanstack/react-router";
import { type ReactNode, useEffect, useEffectEvent } from "react";

import { useAutomations } from "~/api/automation.queries";
import { useAgentLaunchBlock } from "~/api/claude-code.queries";
import { useUnreadCommentsByTask } from "~/api/comment.queries";
import { useTaskRuns, useWorkflowPhasesOf } from "~/api/flow.queries";
import { useNewerRelease } from "~/api/release.queries";
import { useRenameSession } from "~/api/session-title.mutations";
import { useRenameTask } from "~/api/task.mutations";
import { useTaskList, useKnownConversationSession } from "~/api/task.queries";
import { useMissingWorktrees } from "~/api/worktree-presence.queries";
import { useMoveTask } from "~/features/sidebar/api/task.mutations";
import { ClaudeCodeMissingNotice } from "~/features/sidebar/components/claude-code-missing-notice";
import { FlowConversations } from "~/features/sidebar/components/flow-conversations";
import { NewerReleaseNotice } from "~/features/sidebar/components/newer-release-notice";
import { SidebarMenus } from "~/features/sidebar/components/sidebar-menus";
import { SidebarNav } from "~/features/sidebar/components/sidebar-nav";
import { TaskTree } from "~/features/sidebar/components/task-tree";
import { ToolConversations } from "~/features/sidebar/components/tool-conversations";
import { useAutomationsToLookAt } from "~/features/sidebar/hooks/use-automations-to-look-at";
import { useInsightsEntry } from "~/features/sidebar/hooks/use-insights-entry";
import { useNotSentEntry } from "~/features/sidebar/hooks/use-not-sent-entry";
import { useOpenAutomationId } from "~/features/sidebar/hooks/use-open-automation-id";
import { useTaskPlaces } from "~/features/sidebar/hooks/use-task-places";
import {
  automationRows,
  rowShowing,
} from "~/features/sidebar/lib/automation-rows";
import {
  type OpenPlace,
  openRowOf,
  reselectionOf,
  selectionOf,
} from "~/features/sidebar/lib/open-place";
import { phasesShown, withPhaseRows } from "~/features/sidebar/lib/phase-rows";
import {
  heldRowKey,
  runRowHolding,
  runAt,
  stepRowHolding,
  sessionRowKey,
  taskRowKey,
} from "~/features/sidebar/lib/row-keys";
import {
  targetOf,
  toTreeRows,
  type TreeRow,
} from "~/features/sidebar/lib/tree-rows";
import { variantsRowHolding } from "~/features/sidebar/lib/variant-rows";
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
import { useRunRowAction } from "~/hooks/use-row-actions";
import { openSessionAgain } from "~/hooks/use-session-statuses";
import { useShownConversationId } from "~/hooks/use-shown-flow-conversation";
import { useOwnTaskId } from "~/hooks/use-task-on-screen";
import { inSpace } from "~/lib/in-space";
import { MESSAGES } from "~/lib/messages";
import { showsOff } from "~/lib/missing-worktree";
import { notifySaveRefused } from "~/lib/notify";
import { rowActions, rowContextOf, type RowTarget } from "~/lib/row-actions";
import { askWake, keepWakeOf } from "~/lib/session-wake";
import { sidebarSectionOf } from "~/lib/sidebar-sections";
import { runGraphLink } from "~/lib/task-view-search";
import { askTerminalOf, focusTerminalOf } from "~/lib/terminal-focus";

type SidebarContainerProps = { footer: ReactNode };

function useSelectedSessionKeptAwake(
  selected: TreeRow | undefined,
  openSessionId: string | null,
): void {
  const talking = useKnownConversationSession(useShownConversationId());
  const sessionId =
    selected?.kind === "session"
      ? selected.session.id
      : (talking ?? (selected?.kind === "occurrence" ? openSessionId : null));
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
  const { id: openAutomationId, ofArchivedRun } = useOpenAutomationId();
  const openOccurrenceId = useParams({
    strict: false,
    select: (params) => params.occurrenceId ?? null,
  });
  const openAutomation =
    openAutomationId === null
      ? null
      : { id: openAutomationId, occurrenceId: openOccurrenceId };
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
    automation: openAutomation,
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
  const { automations, failed } = useAutomations(space);
  const places = useTaskPlaces(tasks ?? [], { automations, failed });
  const listed = (tasks ?? []).filter(
    ({ id }) => !places.runs.has(id) && !places.unplaced.has(id),
  );
  const stepRows =
    tasks === undefined
      ? []
      : toTreeRows(listed, {
          expanded,
          folded,
          missing,
          runs,
          open: openRowOf(openPlace),
        });
  const phasesOf = useWorkflowPhasesOf(phasesShown(stepRows));
  const taskRows = withPhaseRows(stepRows, phasesOf);
  const rows =
    tasks === undefined
      ? taskRows
      : [
          ...taskRows,
          ...automationRows(automations ?? [], {
            tasks: new Map(
              tasks
                .filter(({ id }) => places.runs.has(id))
                .map((task) => [task.id, task]),
            ),
            taskRuns: runs,
            folded,
            isOff: (task) => showsOff(task, missing.has(task.id)),
            first: taskRows.length === 0,
          }),
        ];
  const active = rowShowing(rows, {
    key: selected,
    automations: automations ?? [],
    runs: places.runs,
    tasks: new Set(
      listed
        .filter((task) => sidebarSectionOf(task) === "label:tasks")
        .map(({ id }) => id),
    ),
  });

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
      variantsRowHolding(runs, openRow),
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
      automation:
        openAutomationId === null
          ? null
          : { id: openAutomationId, occurrenceId: openOccurrenceId },
    };
    actions.navigate(selectionOf(place));
    if (openTaskId !== null) unfoldRunOf(openRowOf(place));
  }, [
    openTaskId,
    openSessionId,
    openPhase,
    openRunId,
    openSeq,
    onNewSession,
    openAutomationId,
    openOccurrenceId,
    actions,
  ]);

  useEffect(
    () =>
      router.subscribe("onResolved", () => {
        reselectOpenRow();
      }),
    [router],
  );

  const targetAt = (key: string): RowTarget | null => {
    const target = tasks === undefined ? null : targetOf(tasks, key);
    const row = rows.find((candidate) => candidate.key === key);
    return (target?.kind === "session" && row?.kind === "variant") ||
      (target?.kind === "task" && row?.kind === "occurrence")
      ? { ...target, titled: false }
      : target;
  };

  const markUnread = (key: string): void => {
    const target = targetAt(key);
    if (target !== null) runRowAction(target, "mark-unread");
  };

  const insights = useInsightsEntry();
  const automationsToLookAt = useAutomationsToLookAt();
  const notSent = useNotSentEntry();

  useSelectedSessionKeptAwake(
    rows.find((row) => row.key === active),
    openSessionId,
  );

  const automationShown =
    openAutomationId !== null && rows.some(({ key }) => key === active);

  return (
    <>
      <SidebarNav
        newTaskDisabledReason={agentLaunchBlock}
        showBoard={space !== null}
        insights={insights}
        automationsToLookAt={automationsToLookAt}
        notSent={notSent}
        automationShown={automationShown}
        ofArchivedRun={ofArchivedRun}
      />
      {rows.length > 0 ? (
        <TaskTree
          rows={rows}
          selected={active}
          newSessionDisabledReason={agentLaunchBlock}
          renaming={renaming}
          menu={menu?.key ?? null}
          onNavigate={actions.navigate}
          onFold={({ key, expanded: open }) => {
            actions.navigate({
              selected,
              expand: open ? null : key,
              collapse: open ? key : null,
            });
          }}
          onAutomationOpen={(automationId) => {
            void navigate({
              to: "/automations/$automationId",
              params: { automationId },
            });
          }}
          onHeldRunOpen={({ id, automationId }) => {
            void navigate({
              to: "/automations/$automationId/runs/$occurrenceId",
              params: { automationId, occurrenceId: id },
            });
          }}
          onRenameStart={actions.startRenaming}
          onRenameEnd={actions.stopRenaming}
          onSessionFocus={focusTerminalOf}
          onSessionOpenAgain={(sessionId) => {
            askTerminalOf(sessionId);
            openSessionAgain(sessionId);
          }}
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
          onVariantOpen={(params) => {
            void navigate({
              to: "/tasks/$taskId/sessions/$sessionId",
              params,
            });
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
          onRunOpen={(run) => {
            void navigate(runGraphLink(run));
          }}
          onMenu={(point) => {
            const target = targetAt(point.key);
            const offered =
              runAt(runs, point.key) !== null ||
              (target !== null && rowActions(target, rowContext).length > 0);
            if (offered) actions.openMenu(point);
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
      <SidebarMenus
        targetAt={targetAt}
        runs={runs}
        rowContext={rowContext}
        onRun={runRowAction}
      />
      <div className="mt-auto flex shrink-0 flex-col">
        {newerRelease !== null && <NewerReleaseNotice release={newerRelease} />}
        {agentLaunchBlock !== null && <ClaudeCodeMissingNotice />}
        <FlowConversations />
        <ToolConversations />
        {footer}
      </div>
    </>
  );
}
