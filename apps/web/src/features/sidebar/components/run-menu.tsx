import type { TaskRun } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import {
  CirclePause,
  CirclePlay,
  RotateCcw,
  Square,
  Workflow,
} from "lucide-react";
import { useState } from "react";

import { ModifiedAgainItem } from "~/components/app-shell/modified-again-item";
import { RunAgainDialog } from "~/components/app-shell/run-again-dialog";
import { StopRunDialog } from "~/components/app-shell/stop-run-dialog";
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from "~/components/ui/context-menu";
import { MenuAtPoint } from "~/features/sidebar/components/menu-at-point";
import type { RowMenuPoint } from "~/features/sidebar/stores/sidebar";
import { usePauseFlow } from "~/hooks/use-pause-flow";
import { useResumeFlow } from "~/hooks/use-resume-flow";
import { useRunAgainFrom } from "~/hooks/use-run-again-from";
import { againOffered, pauseOffered, stopOffered } from "~/lib/run-control";
import { resumableRunOf } from "~/lib/run-look";
import { runGraphLink } from "~/lib/task-view-search";

type RunMenuProps = {
  point: RowMenuPoint | null;
  run: TaskRun;
  onClose: () => void;
};

export function RunMenu({ point, run, onClose }: RunMenuProps) {
  const [asked, setAsked] = useState<"stop" | "again" | null>(null);
  const pause = usePauseFlow();
  const resumeFlow = useResumeFlow(run.taskId);
  const runAgain = useRunAgainFrom(run.taskId);
  const resumable = resumableRunOf(run);
  const closeDialog = (): void => {
    setAsked(null);
  };
  return (
    <>
      <MenuAtPoint point={point} onClose={onClose}>
        <ContextMenuItem asChild>
          <Link {...runGraphLink(run)}>
            <Workflow aria-hidden="true" />
            Open flow
          </Link>
        </ContextMenuItem>
        {resumable === null && pauseOffered(run) ? (
          <ContextMenuItem
            onSelect={() => {
              pause(run.runId);
            }}
          >
            <CirclePause aria-hidden="true" />
            Pause flow
          </ContextMenuItem>
        ) : null}
        {resumable === null ? null : (
          <ContextMenuItem
            onSelect={() => {
              resumeFlow.resume(resumable);
            }}
          >
            <CirclePlay aria-hidden="true" />
            Resume flow
          </ContextMenuItem>
        )}
        {againOffered({ status: run.status, parent: null }) ? (
          <ModifiedAgainItem
            menu="context"
            runId={run.runId}
            icon={<RotateCcw aria-hidden="true" />}
            onPick={() => {
              setAsked("again");
            }}
          />
        ) : null}
        {stopOffered(run) ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              onSelect={() => {
                setAsked("stop");
              }}
            >
              <Square aria-hidden="true" />
              Stop flow…
            </ContextMenuItem>
          </>
        ) : null}
      </MenuAtPoint>
      {asked === "stop" ? (
        <StopRunDialog
          taskId={run.taskId}
          flow={{ runId: run.runId, flowName: run.flowName, parent: null }}
          onClose={closeDialog}
        />
      ) : null}
      {asked === "again" ? (
        <RunAgainDialog
          runId={run.runId}
          earlier={run.number}
          starting={runAgain.starting}
          onStart={(view) => {
            runAgain.start(
              { runId: run.runId, from: "worktree", ab: null },
              { view, onStarted: closeDialog },
            );
          }}
          onClose={closeDialog}
        />
      ) : null}
      {runAgain.dialog}
    </>
  );
}
