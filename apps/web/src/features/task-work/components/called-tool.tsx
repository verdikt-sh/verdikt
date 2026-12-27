import type { StepCall } from "~/features/task-work/api/tool-step.queries";
import { ScriptLog } from "~/features/task-work/components/script-log";
import { StepLogBar } from "~/features/task-work/components/step-log-bar";
import { WorkLine } from "~/features/task-work/components/work-switch";
import {
  toolCommand,
  toolStepEnding,
  toolStepWord,
} from "~/features/task-work/lib/tool-step";
import { MESSAGES } from "~/lib/messages";

export const NO_LOG = { lines: [], dropped: 0, next: 0 };

export function CalledTool({
  read: { followed, failed, failure },
  call,
}: {
  read: StepCall;
  call: NonNullable<StepCall["call"]>;
}) {
  if (failed && followed === null) {
    return <WorkLine>{MESSAGES["TOOL.RUN_NOT_READ"].text}</WorkLine>;
  }
  const detail = followed?.call ?? null;
  const log = followed ?? NO_LOG;
  const running = call.status === "running" || call.status === "waiting";
  const startedAt = call.startedAt ?? call.createdAt;
  return (
    <>
      <ScriptLog
        source={{
          name: call.name,
          command: toolCommand(call.name, call.given),
          log,
          head: detail?.runsIn ?? null,
          ending:
            detail === null
              ? null
              : toolStepEnding(detail, {
                  lines: log.lines,
                  stepFailure: failure,
                }),
          running,
        }}
      />
      <StepLogBar
        ended={running ? null : toolStepWord(call)}
        startedAt={call.status === "refused" ? null : startedAt}
        endedAt={call.endedAt}
      />
    </>
  );
}
