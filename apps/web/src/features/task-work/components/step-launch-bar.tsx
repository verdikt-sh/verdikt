import { useScriptRun } from "~/features/task-work/api/script.queries";
import { LaunchBar } from "~/features/task-work/components/launch-bar";
import { useScriptActions } from "~/features/task-work/hooks/use-script-actions";
import { isLongLaunch } from "~/features/task-work/lib/long-launch";
import { useNow } from "~/hooks/use-now";

export function StepLaunchBar({
  taskId,
  starting,
}: {
  taskId: string;
  starting: boolean;
}) {
  const { data: run } = useScriptRun(taskId, "launch");
  const actions = useScriptActions(taskId, "launch");
  const now = useNow();
  if (
    run === undefined ||
    !(isLongLaunch(run, now) || (starting && run.state.status === "failed"))
  ) {
    return null;
  }
  return (
    <LaunchBar
      runningAgain={actions.runningAgain}
      run={run}
      failure="SCRIPT.LAUNCH_FAILED_STEP"
      onRunAgain={actions.runAgain}
      onStop={actions.stop}
      stopping={actions.stopping}
    />
  );
}
