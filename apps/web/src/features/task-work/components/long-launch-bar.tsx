import { useScriptRun } from "~/features/task-work/api/script.queries";
import { LaunchBar } from "~/features/task-work/components/launch-bar";
import { useScriptActions } from "~/features/task-work/hooks/use-script-actions";
import { isLongLaunch } from "~/features/task-work/lib/long-launch";
import { useNow } from "~/hooks/use-now";

export function LongLaunchBar({ taskId }: { taskId: string }) {
  const launch = useScriptRun(taskId, "launch");
  const actions = useScriptActions(taskId, "launch");
  const now = useNow();
  if (launch.data === undefined || !isLongLaunch(launch.data, now)) {
    return null;
  }
  return (
    <LaunchBar
      run={launch.data}
      onRunAgain={actions.runAgain}
      onStop={actions.stop}
      stopping={actions.stopping}
    />
  );
}
