import type { FlowRun } from "@repo/sdk";
import { type ReactNode, useState } from "react";

import { useRunPausing } from "~/api/flow.mutations";
import { RestartRunDialog } from "~/components/app-shell/restart-run-dialog";
import {
  RunAgainDialogs,
  RunAgainItems,
} from "~/components/app-shell/run-again-menu";
import { StopRunDialog } from "~/components/app-shell/stop-run-dialog";
import { EllipsisMenu } from "~/components/ellipsis-menu";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "~/components/ui/dropdown-menu";
import { usePauseFlow } from "~/hooks/use-pause-flow";
import { useRestartFrom } from "~/hooks/use-restart-from";
import { useResumeFlow } from "~/hooks/use-resume-flow";
import { useRunAgainFrom } from "~/hooks/use-run-again-from";
import { formatCount } from "~/lib/format";
import {
  againOffered,
  pauseOffered,
  playedSteps,
  restartOffered,
  stepName,
  stopOffered,
} from "~/lib/run-control";

type FlowRunMenuProps = {
  taskId: string;
  run: Pick<
    FlowRun,
    "runId" | "flowName" | "status" | "stop" | "paused" | "parent"
  >;
  flow: FlowRun | null;
  resumable: string | null;
  entries?: ReactNode;
};

export function FlowRunMenu({
  taskId,
  run,
  flow,
  resumable,
  entries,
}: FlowRunMenuProps) {
  const [restart, setRestart] = useState<{
    flow: FlowRun;
    index: number;
  } | null>(null);
  const restartFrom = useRestartFrom(taskId);
  const [stopping, setStopping] = useState(false);
  const pause = usePauseFlow();
  const pausing = useRunPausing(run.runId);
  const resumeFlow = useResumeFlow(taskId);
  const played =
    flow !== null && restartOffered(run)
      ? playedSteps(flow).map((each) => ({ ...each, flow }))
      : [];
  const [again, setAgain] = useState<"ab" | "modified" | null>(null);
  const runAgain = useRunAgainFrom(taskId);
  const over = againOffered(run);
  return (
    <>
      <EllipsisMenu label="Flow actions" wide>
        {entries}
        {entries !== undefined &&
        (stopOffered(run) || played.length > 0 || over) ? (
          <DropdownMenuSeparator />
        ) : null}
        {resumable === null && pauseOffered(run) ? (
          <DropdownMenuItem
            onSelect={() => {
              pause(run.runId);
            }}
          >
            Pause flow
          </DropdownMenuItem>
        ) : null}
        {resumable !== null && !pausing ? (
          <DropdownMenuItem
            onSelect={() => {
              resumeFlow.resume(resumable);
            }}
          >
            Resume flow
          </DropdownMenuItem>
        ) : null}
        {played.length > 0 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Restart from step…</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {played.map(({ flow: from, index, step }) => (
                <DropdownMenuItem
                  key={index}
                  onSelect={() => {
                    setRestart({ flow: from, index });
                  }}
                >
                  {formatCount(index + 1)}. {stepName(step)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        {over ? (
          <RunAgainItems
            runId={run.runId}
            onPick={(kind) => {
              setAgain(kind);
            }}
          />
        ) : null}
        {stopOffered(run) ? (
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              setStopping(true);
            }}
          >
            Stop flow…
          </DropdownMenuItem>
        ) : null}
      </EllipsisMenu>
      {restart === null ? null : (
        <RestartRunDialog
          taskId={taskId}
          flow={flow ?? restart.flow}
          index={restart.index}
          restarting={restartFrom.restarting}
          onRestart={(args) => {
            restartFrom.restart(
              { runId: run.runId, index: restart.index, args },
              () => {
                setRestart(null);
              },
            );
          }}
          onClose={() => {
            setRestart(null);
          }}
        />
      )}
      {again === null ? null : (
        <RunAgainDialogs
          taskId={taskId}
          run={run}
          kind={again}
          starting={runAgain.starting}
          onStart={(input, view) => {
            runAgain.start(input, {
              view,
              onStarted: () => {
                setAgain(null);
              },
            });
          }}
          onClose={() => {
            setAgain(null);
          }}
        />
      )}
      {runAgain.dialog}
      {stopping ? (
        <StopRunDialog
          taskId={taskId}
          flow={run}
          onClose={() => {
            setStopping(false);
          }}
        />
      ) : null}
    </>
  );
}
