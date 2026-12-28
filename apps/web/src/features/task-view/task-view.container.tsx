import type { Task, TaskRun, TaskState, WorktreePresence } from "@repo/sdk";
import { TASK_TITLE_LENGTH } from "@repo/sdk/task-title";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useAnyAgentLaunchBlock } from "~/api/agent.queries";
import { useUnreadCommentsByPath } from "~/api/comment.queries";
import { useNotShared } from "~/api/document-sharing.queries";
import { useDocumentList } from "~/api/document.queries";
import { useTaskRuns } from "~/api/flow.queries";
import { useRenameTask } from "~/api/task.mutations";
import { useTaskList } from "~/api/task.queries";
import { useVersionedDocuments } from "~/api/versioned-document.queries";
import { useWorktreePresence } from "~/api/worktree-presence.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { LeftConflictBanner } from "~/components/app-shell/left-conflict-banner";
import { Page, PageHeader, PageTitle } from "~/components/app-shell/page";
import { PutBackBanner } from "~/components/app-shell/put-back-banner";
import { TaskOpenIn } from "~/components/app-shell/task-open-in";
import { LoadingIndicator } from "~/components/loading-indicator";
import { WorktreeFailed } from "~/components/worktree-failed";
import { DocumentList } from "~/features/task-view/components/document-list";
import {
  FlowRunLine,
  type GraphAskProps,
} from "~/features/task-view/components/flow-run-line";
import { HeaderOutputs } from "~/features/task-view/components/header-outputs";
import { MemberOwner } from "~/features/task-view/components/member-owner";
import { MissingTask } from "~/features/task-view/components/missing-task";
import {
  PickedUpActivity,
  PickedUpDocuments,
} from "~/features/task-view/components/picked-up-task";
import { RunList } from "~/features/task-view/components/run-list";
import { SessionList } from "~/features/task-view/components/session-list";
import { TaskBreadcrumb } from "~/features/task-view/components/task-breadcrumb";
import { TaskMenu } from "~/features/task-view/components/task-menu";
import { TaskMeta } from "~/features/task-view/components/task-meta";
import {
  readingOf,
  TaskStateSwitch,
} from "~/features/task-view/components/task-state-switch";
import { TaskViewColumns } from "~/features/task-view/components/task-view-columns";
import { WorktreeMissing } from "~/features/task-view/components/worktree-missing";
import { useViewPosition } from "~/features/task-view/hooks/use-view-position";
import { useArchiveRequestActions } from "~/hooks/use-archive-request";
import { useFlowEntries } from "~/hooks/use-flow-entries";
import { useNow } from "~/hooks/use-now";
import { useRestore } from "~/hooks/use-restore";
import { useRetryWorktree } from "~/hooks/use-retry-worktree";
import { useShortcut } from "~/hooks/use-shortcut";
import { useTaskAutomation } from "~/hooks/use-task-automation";
import { useTaskMoves } from "~/hooks/use-task-moves";
import { useTaskRunning } from "~/hooks/use-task-running";
import { useTurnTaskWithNotice } from "~/hooks/use-turn-task";
import { copyBranch } from "~/lib/copy-branch";
import { restoreRunQuery } from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";
import {
  isMissing,
  type RestoreChoice,
  restoreChoiceOf,
  showsOff,
} from "~/lib/missing-worktree";
import { startsStandalone } from "~/lib/new-session-label";
import { notifySaveRefused } from "~/lib/notify";
import {
  isPickedUp,
  pickedUpEndingOf,
  pickedUpNoteOf,
  pickedUpTurns,
} from "~/lib/picked-up-task";
import { canArchive } from "~/lib/row-actions";
import { documentViewOf, type GraphAsk } from "~/lib/task-view-search";

type WorktreeStateProps = {
  task: Task;
  presence: WorktreePresence | undefined;
  blockReason: string | null;
  onTurn: (state: TaskState) => void;
};

export function TaskViewContainer({ question }: { question: React.ReactNode }) {
  const taskId = useParams({
    from: "/_app/tasks/$taskId/",
    select: (params) => params.taskId,
  });
  const view = useSearch({
    from: "/_app/tasks/$taskId/",
    select: (search) => documentViewOf(search),
  });
  const renameAsked = useSearch({
    from: "/_app/tasks/$taskId/",
    select: (search) => search.rename,
  });
  const graphAsk = useGraphAsk();
  const navigate = useNavigate();
  const taskList = useTaskList();
  const task =
    taskList.data?.tasks.find((candidate) => candidate.id === taskId) ?? null;
  const pickedUp = task !== null && isPickedUp(task);
  const documentList = useDocumentList(
    taskId,
    task?.worktree.status === "ready" && !pickedUp,
  );
  const presence = useWorktreePresence(
    taskId,
    task?.worktree.status === "ready",
  ).data;
  const unreadComments = useUnreadCommentsByPath(taskId);
  const notShared = useNotShared(taskId);
  const documents = useVersionedDocuments(
    task === null || pickedUp ? null : taskId,
  );
  const runs = useTaskRuns([taskId]);
  const runAsked = useSearch({
    from: "/_app/tasks/$taskId/",
    select: (search) => search.run ?? null,
  });
  const shownRun = shownRunOf(runs, runAsked);
  const flowEntries = useFlowEntries({ taskId, sessionId: null }, runs);
  useShortcut("next-flow-step", () => {
    flowEntries.run("next-step");
  });
  const startedBy = useTaskAutomation(taskId);
  const turnTask = useTurnTaskWithNotice();
  const agentLaunchBlock = useAnyAgentLaunchBlock();
  const archiveRequest = useArchiveRequestActions();
  const moves = useTaskMoves();
  const [renaming, setRenaming] = useState(renameAsked);
  const [askSeen, setAskSeen] = useState(renameAsked);
  if (askSeen !== renameAsked) {
    setAskSeen(renameAsked);
    if (renameAsked) {
      setRenaming(true);
    }
  }
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  useViewPosition(taskId, scroll);

  useEffect(() => {
    if (renameAsked) {
      void navigate({
        to: "/tasks/$taskId",
        params: { taskId },
        search: (search) => ({ ...search, rename: false }),
        replace: true,
      });
    }
  }, [renameAsked, navigate, taskId]);

  if (taskList.data === undefined) {
    return taskList.isError ? (
      <TaskLine>{MESSAGES["TASKS.NOT_LOADED"].text}</TaskLine>
    ) : (
      <LoadingIndicator />
    );
  }
  if (task === null) {
    return <MissingTask taskId={taskId} />;
  }
  const onTurn = (state: TaskState) => {
    turnTask({ taskId: task.id, state });
  };
  return (
    <>
      <HeaderPortal slot="title">
        <TaskBreadcrumb
          repoName={task.repoName}
          title={task.title}
          startedBy={startedBy}
        />
      </HeaderPortal>
      <HeaderPortal slot="actions">
        <TaskOpenIn taskId={taskId} />
        <TaskMenu
          branch={task.branch}
          canArchive={!pickedUp && canArchive(task)}
          onRename={
            pickedUp
              ? null
              : () => {
                  setRenaming(true);
                }
          }
          onCopyBranch={(branch) => {
            void copyBranch(branch);
          }}
          onArchive={() => {
            archiveRequest.open(task);
          }}
          moveTargets={moves.targetsOf(task)}
          onMove={(target, opener) => {
            moves.ask({ taskId: task.id, target, opener });
          }}
          flowEntries={flowEntries.entries}
          onFlowEntry={flowEntries.run}
        />
      </HeaderPortal>
      <main
        ref={setScroll}
        aria-label="Task"
        data-scroll-restoration-id={`task-view:${taskId}`}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <Page width="wide">
          <TaskTitle
            task={task}
            renaming={renaming}
            onRenamingChange={setRenaming}
          />
          <TaskMeta
            repoName={task.repoName}
            branch={task.branch}
            startedBy={startedBy}
          >
            <ReadyState
              task={task}
              presence={presence}
              blockReason={agentLaunchBlock}
              onTurn={onTurn}
            />
          </TaskMeta>
          {pickedUp && <PickedUpActivity taskId={task.id} />}
          <HeaderOutputs run={shownRun} />
          <div className="mt-4 flex flex-col gap-2 empty:hidden">
            <PutBackBanner taskId={task.id} />
            <LeftConflictBanner taskId={task.id} edge="around" />
          </div>
          <LastRunLine
            run={shownRun}
            graphAsk={graphAsk}
            onGraphAsked={() => {
              void navigate({
                to: "/tasks/$taskId",
                params: { taskId },
                search: ({ graph: _graph, graphStep: _step, ...search }) =>
                  search,
                replace: true,
              });
            }}
          />
          {listsRuns(task, { runs, presence }) && (
            <RunList taskId={task.id} runs={runs} />
          )}
          {task.worktree.status === "ready" ? (
            <TaskViewColumns
              main={
                pickedUp ? (
                  <PickedUpDocuments
                    taskId={task.id}
                    view={view}
                    scrollParent={scroll}
                    taskTitle={task.title}
                  />
                ) : (
                  <DocumentList
                    layoutFrom="/tasks/$taskId/"
                    documents={documents}
                    failed={documentList.isError}
                    view={view}
                    scrollParent={scroll}
                    taskTitle={task.title}
                    readAt={new Date(documentList.dataUpdatedAt)}
                    unreadComments={unreadComments}
                    notShared={notShared}
                  />
                )
              }
              aside={
                <SessionList
                  taskId={task.id}
                  sessions={task.sessions}
                  taskOff={showsOff(task, isMissing(presence))}
                  newSessionDisabledReason={agentLaunchBlock}
                  ended={pickedUpEndingOf(task)}
                  runs={runs}
                  shown={shownRun}
                  now={new Date(taskList.dataUpdatedAt)}
                  standalone={startsStandalone(task, runs)}
                  note={pickedUpNoteOf(task)}
                />
              }
            />
          ) : (
            <WorktreeLine task={task} />
          )}
        </Page>
        {question}
      </main>
    </>
  );
}

function useGraphAsk(): GraphAsk | null {
  const graphAsked = useSearch({
    from: "/_app/tasks/$taskId/",
    select: (search) => search.graph === true,
  });
  const graphStep = useSearch({
    from: "/_app/tasks/$taskId/",
    select: (search) => search.graphStep ?? null,
  });
  return graphAsked ? { step: graphStep } : null;
}

function shownRunOf(
  runs: readonly TaskRun[],
  asked: string | null,
): TaskRun | null {
  return runs.find(({ runId }) => runId === asked) ?? runs.at(-1) ?? null;
}

function listsRuns(
  task: Task,
  {
    runs,
    presence,
  }: { runs: readonly TaskRun[]; presence: WorktreePresence | undefined },
): boolean {
  return (
    runs.length > 0 &&
    task.worktree.kind === "worktree" &&
    task.worktree.status === "ready" &&
    !isPickedUp(task) &&
    !isMissing(presence)
  );
}

function LastRunLine({
  run,
  graphAsk,
  onGraphAsked,
}: GraphAskProps & { run: TaskRun | null }) {
  const now = useNow();
  return run === null ? null : (
    <FlowRunLine
      taskId={run.taskId}
      run={run}
      now={now}
      graphAsk={graphAsk}
      onGraphAsked={onGraphAsked}
    />
  );
}

function TaskTitle({
  task,
  renaming,
  onRenamingChange,
}: {
  task: Task;
  renaming: boolean;
  onRenamingChange: (renaming: boolean) => void;
}) {
  const renameTask = useRenameTask();
  if (task.pickedUp !== null) {
    return (
      <>
        <MemberOwner name={task.pickedUp.memberName} readOnly={false} />
        <PageHeader title={task.title} scale="view" />
      </>
    );
  }
  return (
    <PageTitle
      title={task.title}
      fieldLabel="Task title"
      maxLength={TASK_TITLE_LENGTH}
      renaming={renaming}
      onRenamingChange={onRenamingChange}
      onRename={(title) => {
        renameTask.mutate(
          { taskId: task.id, title },
          {
            onError: (error) => {
              notifySaveRefused(error);
            },
          },
        );
      }}
    />
  );
}

function ReadyState({ presence, ...state }: WorktreeStateProps) {
  if (state.task.worktree.status !== "ready") {
    return null;
  }
  return isPickedUp(state.task) ? (
    <PickedUpState {...state} />
  ) : (
    <WorktreeState presence={presence} {...state} />
  );
}

function WorktreeState({
  task,
  presence,
  blockReason,
  onTurn,
}: WorktreeStateProps) {
  const running = useTaskRunning(task.id);
  const run = useQuery({
    ...restoreRunQuery(task.id),
    enabled: task.state === "off",
  }).data?.run;
  if (run?.failure === null) {
    return null;
  }
  if (isMissing(presence)) {
    return (
      <RestoreInPlace
        task={task}
        choice={restoreChoiceOf(presence)}
        blockReason={blockReason}
      />
    );
  }
  return (
    <TaskStateSwitch
      reading={readingOf({
        state: task.state,
        running,
        sessionOn: task.sessions.some((session) => session.state === "on"),
      })}
      disabledReason={blockReason}
      turns="on-and-off"
      onTurn={onTurn}
    />
  );
}

function PickedUpState({
  task,
  blockReason,
  onTurn,
}: Omit<WorktreeStateProps, "presence">) {
  const running = useTaskRunning(task.id);
  return (
    <TaskStateSwitch
      reading={readingOf({
        state: task.state,
        running,
        sessionOn: task.sessions.some((session) => session.state === "on"),
      })}
      disabledReason={blockReason}
      turns={pickedUpTurns(task) ? "on-and-off" : "none"}
      onTurn={onTurn}
    />
  );
}

function RestoreInPlace({
  task,
  choice,
  blockReason,
}: {
  task: Task;
  choice: RestoreChoice;
  blockReason: string | null;
}) {
  const restore = useRestore();
  return (
    <WorktreeMissing
      choice={choice}
      blockReason={blockReason}
      onRestore={() => {
        restore({
          kind: "worktree",
          taskId: task.id,
          title: task.title,
          branch: choice.branch,
        });
      }}
    />
  );
}

function WorktreeLine({ task }: { task: Task }) {
  const { worktree } = task;
  const retry = useRetryWorktree(task);
  if (worktree.status === "creating" && worktree.kind === "worktree") {
    return <TaskLine>{MESSAGES["WORKTREE.CREATING"].text}</TaskLine>;
  }
  if (worktree.status === "failed") {
    return (
      <TaskLine>
        <WorktreeFailed failure={worktree.failure} {...retry} />
      </TaskLine>
    );
  }
  return null;
}

function TaskLine({ children }: { children: React.ReactNode }) {
  return <p className="mt-7 text-body-muted">{children}</p>;
}
