import type { FlowRun, FlowRunSkillStep, StepTarget } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { Ellipsis, Lock, Workflow } from "lucide-react";
import { useState } from "react";

import { useRunPausing } from "~/api/flow.mutations";
import { useFlowRunAt, useTaskRuns } from "~/api/flow.queries";
import { LeftConflictBanner } from "~/components/app-shell/left-conflict-banner";
import { StopRunDialog } from "~/components/app-shell/stop-run-dialog";
import { FlowEntryItems } from "~/components/flow-entry-items";
import { RestartRunDialog } from "~/components/restart-run-dialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { AttemptsRow } from "~/features/task-work/components/attempts-row";
import { EndedSubFlowBanner } from "~/features/task-work/components/ended-sub-flow-banner";
import { FlowProgress } from "~/features/task-work/components/flow-progress";
import { HeldStepBanner } from "~/features/task-work/components/held-step-banner";
import { LaneBar } from "~/features/task-work/components/lane-bar";
import { RoundsMenu } from "~/features/task-work/components/rounds-menu";
import {
  RunAgainDialogs,
  RunAgainItems,
} from "~/features/task-work/components/run-again-menu";
import { ShownWithRoom } from "~/features/task-work/components/shown-with-room";
import { SubStepHeading } from "~/features/task-work/components/sub-step-heading";
import { AnsweredStep } from "~/features/task-work/components/suspended-step";
import { VariantLeftBanner } from "~/features/task-work/components/variant-left-banner";
import { VersionChoiceBanner } from "~/features/task-work/components/version-choice-banner";
import { WaitingSubFlowBanner } from "~/features/task-work/components/waiting-sub-flow-banner";
import { useFollowsTheNextStep } from "~/features/task-work/hooks/use-follows-the-next-step";
import { useAdvanceFlow } from "~/hooks/use-advance-flow";
import { usePauseFlow } from "~/hooks/use-pause-flow";
import { useRestartFrom } from "~/hooks/use-restart-from";
import { useResumeFlow } from "~/hooks/use-resume-flow";
import { useRunAgainFrom } from "~/hooks/use-run-again-from";
import { useShortcut } from "~/hooks/use-shortcut";
import {
  type FlowEntry,
  type FlowEntryId,
  flowEntriesOf,
} from "~/lib/flow-entries";
import { shortDigestOf, sourceNameOf } from "~/lib/flow-launch-from";
import { formatCount } from "~/lib/format";
import { awaitsAChoice } from "~/lib/merge-choice";
import {
  againOffered,
  isOver,
  pauseOffered,
  playedSteps,
  restartOffered,
  resumeOffered,
  stepName,
  stopOffered,
} from "~/lib/run-control";
import { isEarlierSession } from "~/lib/step-attempts";
import { conflictedMergeOf } from "~/lib/step-runs";
import { graphLink } from "~/lib/task-view-search";
import type { PhaseShown } from "~/lib/workflow-status";

type FlowStripProps = {
  taskId: string;
  target: StepTarget;
  offersNextStep: boolean;
  attempt?: number | null;
  phase?: PhaseShown | undefined;
};

const RUNS_AS_YOU = "Runs as you, with the network. Trust is its permission.";

function useShownRun(target: StepTarget): ReturnType<typeof useFlowRunAt> {
  const { run, next } = useFlowRunAt(target);
  const pausing = useRunPausing(run?.runId ?? "");
  return {
    run: run !== null && pausing ? { ...run, paused: true } : run,
    next,
  };
}

export function FlowStrip({
  taskId,
  target,
  offersNextStep,
  attempt = null,
  phase,
}: FlowStripProps) {
  const { run, next } = useShownRun(target);
  const { advancing, advance } = useAdvanceFlow();
  const navigate = useNavigate();
  const runs = useTaskRuns([taskId]);
  const earlier =
    attempt !== null ||
    (target.kind === "session" && isEarlierSession(runs, target.sessionId));
  useFollowsTheNextStep({ taskId, target, next: earlier ? undefined : next });
  const merge = conflictedMergeOf(runs, run);
  const canAdvance =
    offersNextStep &&
    !earlier &&
    target.kind === "session" &&
    !awaitsAChoice(merge);
  const entries = flowEntriesOf({ taskId, flow: run, canAdvance });
  const onNext = (): void => {
    if (run !== null && canAdvance && target.kind === "session") {
      advance(target.sessionId, run);
    }
  };
  useShortcut("next-flow-step", onNext);
  useShortcut("toggle-flow-graph", () => {
    if (run !== null) {
      void navigate(graphLink(taskId));
    }
  });
  if (run === null) {
    return null;
  }
  const current = run.steps[run.stepIndex];
  return (
    <>
      <section
        aria-label="Flow"
        className="@container flex h-header-row shrink-0 items-center gap-3 border-b px-4 text-row"
      >
        <Workflow
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span className="-mr-1 flex h-lh min-w-8 shrink-9999 flex-wrap items-baseline gap-x-2 overflow-hidden">
          <SubStepHeading run={run} phase={phase} />
        </span>
        <ShownWithRoom className="flex-1 basis-0">
          {run.source !== null && (
            <span className="font-mono text-note-muted">
              {sourceNameOf(run.source)}
            </span>
          )}
          {current?.kind === "skill" && current.version !== null && (
            <SkillVersion version={current.version} />
          )}
        </ShownWithRoom>
        {current?.kind === "script" ? <LogBadge /> : null}
        <RoundsMenu
          taskId={taskId}
          runId={run.runId}
          seq={run.seq}
          round={run.round}
        />
        <FlowProgress
          taskId={taskId}
          run={run}
          offersNextStep={canAdvance}
          advancing={advancing}
          onNext={onNext}
        />
        <FlowRunMenu
          taskId={taskId}
          run={run}
          entries={entries}
          onEntry={(id) => {
            if (id === "next-step") onNext();
          }}
        />
      </section>
      <LeftConflictBanner taskId={taskId} edge="top" />
      {earlier ? null : (
        <>
          <AnsweredStep run={run} />
          <HeldStepBanner
            key={`${run.runId}:${String(run.seq)}`}
            taskId={taskId}
            run={run}
          />
          <VersionChoiceBanner run={run} merge={merge} />
          <VariantLeftBanner taskId={taskId} target={target} />
        </>
      )}
      {earlier || run.parent === null || !isOver(run.status) ? null : (
        <EndedSubFlowBanner taskId={taskId} parent={run.parent} />
      )}
      <WaitingSubFlowBanner taskId={taskId} runId={run.runId} />
      <LaneBar runId={run.runId} seq={run.seq} />
      <AttemptsRow
        taskId={taskId}
        runId={run.runId}
        seq={run.seq}
        attempt={attempt}
        sessionId={target.kind === "session" ? target.sessionId : null}
      />
    </>
  );
}

function FlowRunMenu({
  taskId,
  run,
  entries,
  onEntry,
}: {
  taskId: string;
  run: FlowRun;
  entries: readonly FlowEntry[];
  onEntry: (id: FlowEntryId) => void;
}) {
  const [restartAt, setRestartAt] = useState<number | null>(null);
  const restartFrom = useRestartFrom(taskId);
  const [stopping, setStopping] = useState(false);
  const pause = usePauseFlow();
  const pausing = useRunPausing(run.runId);
  const resumeFlow = useResumeFlow(taskId);
  const played = restartOffered(run) ? playedSteps(run) : [];
  const [again, setAgain] = useState<"ab" | "modified" | null>(null);
  const runAgain = useRunAgainFrom(taskId);
  const over = againOffered(run);
  return (
    <>
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost-muted"
                size="icon-sm"
                aria-label="Flow actions"
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Flow actions</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-auto max-w-80 min-w-56">
          <FlowEntryItems menu="dropdown" entries={entries} onRun={onEntry} />
          {stopOffered(run) || played.length > 0 || over ? (
            <DropdownMenuSeparator />
          ) : null}
          {pauseOffered(run) ? (
            <DropdownMenuItem
              onSelect={() => {
                pause(run.runId);
              }}
            >
              Pause flow
            </DropdownMenuItem>
          ) : null}
          {resumeOffered(run) && !pausing ? (
            <DropdownMenuItem
              onSelect={() => {
                resumeFlow.resume(run.runId);
              }}
            >
              Resume flow
            </DropdownMenuItem>
          ) : null}
          {played.length > 0 ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                Restart from step…
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {played.map(({ index, step }) => (
                  <DropdownMenuItem
                    key={index}
                    onSelect={() => {
                      setRestartAt(index);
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
        </DropdownMenuContent>
      </DropdownMenu>
      {restartAt === null ? null : (
        <RestartRunDialog
          flow={run}
          index={restartAt}
          restarting={restartFrom.restarting}
          onRestart={(args) => {
            restartFrom.restart(
              { runId: run.runId, index: restartAt, args },
              () => {
                setRestartAt(null);
              },
            );
          }}
          onClose={() => {
            setRestartAt(null);
          }}
        />
      )}
      {again === null ? null : (
        <RunAgainDialogs
          taskId={taskId}
          run={run}
          kind={again}
          starting={runAgain.starting}
          onStart={(input) => {
            runAgain.start(input, () => {
              setAgain(null);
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

function SkillVersion({
  version: { skill, level, digest },
}: {
  version: NonNullable<FlowRunSkillStep["version"]>;
}) {
  return (
    <span
      className="shrink-0 pl-3 font-mono text-note-muted"
      title={`This step runs the ${level} skill /${skill} as it was when the run started.`}
    >
      skill {shortDigestOf(digest)}
    </span>
  );
}

function LogBadge() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="hint" tabIndex={0} className="hidden @xl:flex">
          <Lock aria-hidden="true" />
          Log
        </Badge>
      </TooltipTrigger>
      <TooltipContent>{RUNS_AS_YOU}</TooltipContent>
    </Tooltip>
  );
}
