import type { RestoreRun, Task } from "@repo/sdk";
import { RotateCw } from "lucide-react";

import { Button } from "~/components/ui/button";
import { useScriptRun } from "~/features/task-work/api/script.queries";
import { RestoreProgress } from "~/features/task-work/components/restore-progress";
import {
  ScriptLog,
  scriptRunLogSource,
} from "~/features/task-work/components/script-log";
import { restoreStepsOf } from "~/lib/restore-steps";

type RestoringWorkProps = {
  task: Task;
  run: RestoreRun;
  onTryAgain: () => void;
  launchScreen: React.ReactNode;
};

function LaunchRestoring({
  taskId,
  restore,
  sessionTitle,
  onCheckout,
  launchScreen,
}: {
  taskId: string;
  restore: RestoreRun;
  sessionTitle: string | null;
  onCheckout: boolean;
  launchScreen: React.ReactNode;
}) {
  const launch = useScriptRun({ taskId, script: "launch" });
  const run = launch.data;
  const steps = restoreStepsOf(
    { ...restore, port: restore.port ?? run?.port ?? null },
    { sessionTitle, onCheckout },
  );
  switch (run?.state.status) {
    case "waiting":
    case "declined":
    case "failed":
      return launchScreen;
    case "running":
      return (
        <RestoreProgress
          variant={restore.kind}
          base={restore.worktree.base}
          onCheckout={onCheckout}
          steps={steps}
          log={<ScriptLog inset source={scriptRunLogSource(run)} />}
        />
      );
    case undefined:
    case "absent":
    case "idle":
    case "passed":
    case "starting":
      return (
        <RestoreProgress
          variant={restore.kind}
          base={restore.worktree.base}
          onCheckout={onCheckout}
          steps={steps}
        />
      );
  }
}

export function RestoringWork({
  task,
  run,
  onTryAgain,
  launchScreen,
}: RestoringWorkProps) {
  const sessionTitle =
    task.sessions.find(({ id }) => id === run.sessionId)?.title ?? null;
  const onCheckout = task.worktree.kind === "checkout";
  if (run.failure !== null) {
    return (
      <RestoreProgress
        variant={run.kind}
        base={run.worktree.base}
        onCheckout={onCheckout}
        steps={restoreStepsOf(run, { sessionTitle, onCheckout })}
        actions={
          <Button size="sm" variant="outline" onClick={onTryAgain}>
            <RotateCw aria-hidden="true" />
            Try again
          </Button>
        }
      />
    );
  }
  if (run.step === "launch") {
    return (
      <LaunchRestoring
        taskId={task.id}
        restore={run}
        sessionTitle={sessionTitle}
        onCheckout={onCheckout}
        launchScreen={launchScreen}
      />
    );
  }
  return (
    <RestoreProgress
      variant={run.kind}
      base={run.worktree.base}
      onCheckout={onCheckout}
      steps={restoreStepsOf(run, { sessionTitle, onCheckout })}
    />
  );
}
