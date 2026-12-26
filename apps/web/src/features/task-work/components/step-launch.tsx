import type { ReactNode } from "react";

import { useScriptRun } from "~/features/task-work/api/script.queries";
import { ScriptDecision } from "~/features/task-work/components/script-decision";
import { StepLaunchBar } from "~/features/task-work/components/step-launch-bar";
import { useScriptActions } from "~/features/task-work/hooks/use-script-actions";

type StepLaunchProps = {
  taskId: string;
  running: boolean;
  starting: boolean;
  children: ReactNode;
};

export function StepLaunch({
  taskId,
  running,
  starting,
  children,
}: StepLaunchProps) {
  const launch = useScriptRun({
    taskId,
    script: "launch",
    enabled: running,
  });
  const actions = useScriptActions(taskId, "launch");
  const run = launch.data;
  const status = run?.state.status;
  if (
    run !== undefined &&
    running &&
    starting &&
    (status === "waiting" || status === "declined")
  ) {
    return (
      <ScriptDecision
        run={run}
        readAt={launch.dataUpdatedAt}
        actions={actions}
        declined="SCRIPT.LAUNCH_DECLINED_STEP"
      />
    );
  }
  return (
    <>
      {children}
      {running ? (
        <StepLaunchBar run={run} starting={starting} actions={actions} />
      ) : null}
    </>
  );
}
