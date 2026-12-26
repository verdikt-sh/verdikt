import type { FlowRunStep } from "@repo/sdk";
import type { ReactNode } from "react";

import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle } from "~/components/app-shell/page";
import { TaskOpenIn } from "~/components/app-shell/task-open-in";
import { StatusGlyph } from "~/components/status-glyph";
import { WorkTitle } from "~/components/work-title";
import { FlowStrip } from "~/features/task-work/components/flow-strip";
import { WorkLine } from "~/features/task-work/components/work-switch";
import { runStepTitleOf } from "~/lib/flow-step";
import { statusLook } from "~/lib/run-status";

export function StepHeader({
  taskId,
  taskTitle,
  children,
}: {
  taskId: string;
  taskTitle: string;
  children: ReactNode;
}) {
  return (
    <>
      <HeaderPortal slot="title">
        <span className="flex min-w-0 items-center gap-2">
          <WorkTitle taskId={taskId} title={taskTitle} />
          <span
            aria-hidden="true"
            className="shrink-0 text-intro-muted text-muted-foreground/50"
          >
            /
          </span>
          {children}
        </span>
      </HeaderPortal>
      <HeaderPortal slot="actions">
        <TaskOpenIn taskId={taskId} />
      </HeaderPortal>
    </>
  );
}

export function StepNotice({
  taskId,
  taskTitle,
  runId,
  seq,
  step,
  message,
  body = null,
}: {
  taskId: string;
  taskTitle: string;
  runId: string;
  seq: number;
  step: FlowRunStep;
  message: string;
  body?: ReactNode;
}) {
  return (
    <>
      <StepHeader taskId={taskId} taskTitle={taskTitle}>
        <HeaderTitle>{runStepTitleOf(step)}</HeaderTitle>
        <StatusGlyph status={statusLook(step.status).glyph} />
      </StepHeader>
      <FlowStrip
        taskId={taskId}
        target={{ kind: "step", runId, seq }}
        offersNextStep={false}
      />
      {body ?? (
        <section aria-label="Step" className="flex min-h-0 flex-1 flex-col">
          <WorkLine>{message}</WorkLine>
        </section>
      )}
    </>
  );
}
