import type { FlowInput } from "@repo/sdk";
import { useSearch } from "@tanstack/react-router";

import { useFlowFill } from "~/features/new-task/stores/flow-fills";
import type { StartLike } from "~/lib/flow-form";

export function useStartLike(flowId: string): StartLike | null {
  const { like: taskId } = useSearch({ from: "/_app/new-task" });
  const { like } = useFlowFill(flowId);
  return like?.taskId === taskId ? (like ?? null) : null;
}

export function useSecretAskedAgain(
  flowId: string,
  known: { inputs: readonly FlowInput[] } | null,
): string | null {
  const like = useStartLike(flowId);
  if (like === null || known === null) {
    return null;
  }
  const { secrets } = like;
  return (
    known.inputs.find(({ name, secret }) =>
      secrets.length === 0 ? secret : secrets.includes(name),
    )?.name ?? null
  );
}
