import type { ScriptRun } from "@repo/sdk";

import { LaunchBar } from "~/features/task-work/components/launch-bar";
import type { ScriptActions } from "~/features/task-work/hooks/use-script-actions";
import { isLongLaunch } from "~/features/task-work/lib/long-launch";
import { useNow } from "~/hooks/use-now";

export function StepLaunchBar({
  run,
  starting,
  actions,
}: {
  run: ScriptRun | undefined;
  starting: boolean;
  actions: ScriptActions;
}) {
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
