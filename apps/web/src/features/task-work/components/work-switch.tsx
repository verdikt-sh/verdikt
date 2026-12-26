import type { ScriptName, ScriptRun, Task } from "@repo/sdk";

import { useAgentLaunchBlock } from "~/api/claude-code.queries";
import { useMissingWorktree } from "~/api/worktree-presence.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Stage } from "~/components/ui/stage";
import { WorktreeFailed } from "~/components/worktree-failed";
import { useRestoreRun } from "~/features/task-work/api/restore.queries";
import { useScriptRun } from "~/features/task-work/api/script.queries";
import { LaunchBar } from "~/features/task-work/components/launch-bar";
import { MissingWorktree } from "~/features/task-work/components/missing-worktree";
import { OffBar } from "~/features/task-work/components/off-bar";
import { RestoringWork } from "~/features/task-work/components/restoring-work";
import { ScriptDecision } from "~/features/task-work/components/script-decision";
import {
  ScriptLog,
  scriptRunLogSource,
} from "~/features/task-work/components/script-log";
import {
  type ScriptActions,
  useScriptActions,
} from "~/features/task-work/hooks/use-script-actions";
import { isLongLaunch } from "~/features/task-work/lib/long-launch";
import { useNow } from "~/hooks/use-now";
import { useRestore } from "~/hooks/use-restore";
import { useRetryWorktree } from "~/hooks/use-retry-worktree";
import { MESSAGES } from "~/lib/messages";
import { asksAgain, replayedBranch } from "~/lib/missing-worktree";

const LAUNCH: ScriptName = "launch";

const TEARDOWN: ScriptName = "teardown";

type WorkSwitchProps = {
  task: Task;
  off: React.ReactNode;
  ready: React.ReactNode;
  session?: SessionWork | undefined;
};

type SessionWork = {
  waking: React.ReactNode;
  newConversation: React.ReactNode;
};

export function WorkSwitch({ task, off, ready, session }: WorkSwitchProps) {
  const restoreRun = useRestoreRun(task.id);
  const blockReason = useAgentLaunchBlock();
  const restore = useRestore();
  const worktreeRetry = useRetryWorktree(task);
  const restoring = restoreRun.data?.run ?? null;
  const missing = useMissingWorktree(task);
  const missingWork = missing && (
    <MissingWorktree
      presence={missing}
      repoName={task.repoName}
      blockReason={blockReason}
      onRestore={(branch) => {
        restore({
          kind: "worktree",
          taskId: task.id,
          title: task.title,
          branch,
        });
      }}
    />
  );
  if (restoring !== null) {
    if (missingWork !== null && asksAgain(restoring)) {
      return missingWork;
    }
    return (
      <RestoringWork
        task={task}
        run={restoring}
        onTryAgain={() => {
          const branch = replayedBranch(restoring.kind);
          restore(
            branch === null
              ? { kind: "task", taskId: task.id, title: task.title }
              : {
                  kind: "worktree",
                  taskId: task.id,
                  title: task.title,
                  branch,
                },
          );
        }}
        launchScreen={<ReadyWork task={task} ready={ready} session={session} />}
      />
    );
  }
  const { worktree } = task;
  if (worktree.status === "creating") {
    return <WorkLine>{MESSAGES["WORKTREE.CREATING"].text}</WorkLine>;
  }
  if (worktree.status === "failed") {
    return (
      <WorkLine>
        <WorktreeFailed failure={worktree.failure} {...worktreeRetry} />
      </WorkLine>
    );
  }
  if (missingWork !== null) {
    return missingWork;
  }
  if (task.state === "off") {
    return off;
  }
  return <ReadyWork task={task} ready={ready} session={session} />;
}

function ReadyWork({
  task,
  ready,
  session,
}: Pick<WorkSwitchProps, "ready" | "session"> & { task: Task }) {
  const launch = useScriptRun({ taskId: task.id, script: LAUNCH });
  const actions = useScriptActions(task.id, LAUNCH);
  const waking = session?.waking ?? null;
  const now = useNow();
  if (launch.data === undefined) {
    return launch.isError || waking === null ? (
      <ScriptNotLoaded failed={launch.isError} />
    ) : (
      waking
    );
  }
  const run: ScriptRun = launch.data;
  if (
    run.state.status === "running" &&
    waking !== null &&
    !isLongLaunch(run, now)
  ) {
    return waking;
  }
  switch (run.state.status) {
    case "starting":
      return waking ?? <LoadingIndicator />;
    case "waiting":
    case "declined":
      return (
        <ScriptDecision
          run={run}
          readAt={launch.dataUpdatedAt}
          actions={actions}
        />
      );
    case "idle":
    case "running":
    case "failed":
      return (
        <section aria-label="Task" className="flex min-h-0 flex-1 flex-col">
          <ScriptLog source={scriptRunLogSource(run)} />
          <LaunchBar
            runningAgain={actions.runningAgain}
            run={run}
            onRunAgain={actions.runAgain}
            onStop={actions.stop}
            stopping={actions.stopping}
            newConversation={session?.newConversation}
          />
        </section>
      );
    case "passed":
    case "absent":
      return ready;
  }
}

export function OffWork({ task }: { task: Task }) {
  const teardown = useScriptRun({ taskId: task.id, script: TEARDOWN });
  const actions = useScriptActions(task.id, TEARDOWN);
  if (teardown.data === undefined) {
    return <ScriptNotLoaded failed={teardown.isError} />;
  }
  const run: ScriptRun = teardown.data;
  return (
    <section aria-label="Task" className="flex min-h-0 flex-1 flex-col">
      <OffScript run={run} readAt={teardown.dataUpdatedAt} actions={actions} />
      {run.state.status === "failed" && (
        <LaunchBar
          runningAgain={actions.runningAgain}
          run={run}
          onRunAgain={actions.runAgain}
          onStop={actions.stop}
          stopping={actions.stopping}
        />
      )}
      <OffBar />
    </section>
  );
}

function OffScript({
  run,
  readAt,
  actions,
}: {
  run: ScriptRun;
  readAt: number;
  actions: ScriptActions;
}) {
  switch (run.state.status) {
    case "starting":
      return <LoadingIndicator />;
    case "waiting":
    case "declined":
      return <ScriptDecision run={run} readAt={readAt} actions={actions} />;
    case "running":
    case "passed":
    case "failed":
      return <ScriptLog source={scriptRunLogSource(run)} />;
    case "absent":
    case "idle":
      return <div className="flex-1" />;
  }
}

function ScriptNotLoaded({ failed }: { failed: boolean }) {
  return failed ? (
    <WorkLine>{MESSAGES["SCRIPT.NOT_LOADED"].text}</WorkLine>
  ) : (
    <LoadingIndicator />
  );
}

export function WorkLine({ children }: { children: React.ReactNode }) {
  return (
    <section aria-label="Task" className="flex min-h-0 flex-1 flex-col">
      <Stage>
        <div className="px-8">
          <p className="mx-auto max-w-170 text-center text-body-muted">
            {children}
          </p>
        </div>
      </Stage>
    </section>
  );
}
