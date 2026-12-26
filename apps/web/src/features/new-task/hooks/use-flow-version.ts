import type { FlowDetail, FlowSummary, LaunchFrom } from "@repo/sdk";
import { useState } from "react";

import { useFlow } from "~/api/flow.queries";
import { flowNamedIn } from "~/features/new-task/lib/skill-tokens";
import type { StartAsk } from "~/lib/start-ask";

export type PickedVersion = {
  flow: FlowDetail | null;
  from: LaunchFrom;
  start: StartAsk;
  choose: (from: LaunchFrom) => void;
};

export function useFlowVersion(
  prompt: string,
  { flows, start }: { flows: readonly FlowSummary[]; start: StartAsk },
): PickedVersion {
  const id = flowNamedIn(prompt, flows)?.id ?? null;
  const [chosen, setChosen] = useState<{ id: string; from: LaunchFrom } | null>(
    null,
  );
  const { flow } = useFlow(id, { start });
  return {
    flow,
    from: flow !== null && chosen?.id === id ? chosen.from : "base",
    start,
    choose: (from) => {
      setChosen(id === null ? null : { id, from });
    },
  };
}
