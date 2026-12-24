import type { ScriptRun } from "@repo/sdk";
import { LoaderCircle, RotateCw } from "lucide-react";

import { Banner } from "~/components/ui/banner";
import { HowScriptsWork } from "~/features/task-work/components/how-scripts-work";
import { isLongLaunch } from "~/features/task-work/lib/long-launch";
import { scriptMessages } from "~/features/task-work/lib/script-end";
import { useNow } from "~/hooks/use-now";
import { MESSAGES } from "~/lib/messages";
import { scriptFileName } from "~/lib/script-file";

type LaunchBarProps = {
  run: ScriptRun;
  failure?: "SCRIPT.LAUNCH_FAILED_STEP";
  onRunAgain: () => void;
  onStop: () => void;
  stopping: boolean;
  newConversation?: React.ReactNode;
  runningAgain: boolean;
};

export function LaunchBar({
  run,
  failure,
  onRunAgain,
  onStop,
  stopping,
  newConversation,
  runningAgain,
}: LaunchBarProps) {
  const long = isLongLaunch(run, useNow());
  if (run.state.status === "running") {
    const still = MESSAGES["SCRIPT.STILL_RUNNING"];
    const running = long ? still : MESSAGES["SCRIPT.RUNNING"];
    return (
      <Banner
        tone="muted"
        fit={long ? "wrap" : "line"}
        role="status"
        edge="bottom"
        icon={
          <LoaderCircle
            aria-hidden="true"
            className="size-3.5 animate-spin text-muted-foreground motion-reduce:animate-pulse!"
          />
        }
        title={running.text.replace("{file}", scriptFileName(run))}
        aside={<HowScriptsWork />}
        actions={
          long
            ? [{ label: still.action, onClick: onStop, disabled: stopping }]
            : []
        }
      />
    );
  }
  const failed = MESSAGES[failure ?? scriptMessages(run.script).failed];
  return (
    <Banner
      tone="destructive"
      role="alert"
      edge="bottom"
      icon={
        <span
          aria-hidden="true"
          className="size-1.5 shrink-0 rounded-full bg-destructive"
        />
      }
      title={failed.text}
      detail={failed.detail}
      aside={
        <>
          <HowScriptsWork />
          {newConversation}
        </>
      }
      actions={[
        {
          label: newConversation === undefined ? failed.action : "Retry",
          icon: <RotateCw aria-hidden="true" />,
          busy: runningAgain,
          onClick: onRunAgain,
        },
      ]}
    />
  );
}
