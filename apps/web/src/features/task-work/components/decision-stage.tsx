import type { FlowRun } from "@repo/sdk";
import { useRef } from "react";

import { SuspendedStep } from "~/features/task-work/components/suspended-step";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";

const RunBehind = loadedComponent(
  loadedCode(
    () =>
      import("~/features/task-work/components/run-behind").then(
        (module) => module.RunBehind,
      ),
    "flow graph",
  ),
);

export function DecisionStage({
  taskId,
  run,
}: {
  taskId: string;
  run: FlowRun;
}) {
  const card = useRef<HTMLDivElement>(null);
  return (
    <section
      aria-label="Step"
      className="@container relative flex min-h-0 flex-1 flex-col bg-card"
    >
      <div
        ref={card}
        className="absolute inset-x-4 bottom-4 z-20 mx-auto flex max-h-[calc(100%-7rem)] max-w-xl flex-col @2xl:inset-x-auto @2xl:inset-y-0 @2xl:right-4 @2xl:my-auto @2xl:h-fit @2xl:max-h-[calc(100%-2rem)] @2xl:w-88 @4xl:right-8 @4xl:w-104 @6xl:right-16 @6xl:w-120"
      >
        <SuspendedStep taskId={taskId} run={run} />
      </div>
      <RunBehind taskId={taskId} run={run} over={card} />
    </section>
  );
}
