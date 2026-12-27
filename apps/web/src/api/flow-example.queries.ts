import type { AddFlowExampleInput, FlowExample } from "@repo/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

const NONE: readonly FlowExample[] = [];

export function useFlowExamples(repoId: string | null): readonly FlowExample[] {
  const read = useQuery({
    ...orpc.flow.examples.queryOptions({ input: { repoId: repoId ?? "" } }),
    enabled: repoId !== null,
  });
  return read.data?.examples ?? NONE;
}

export function useAddFlowExample() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.addExample.mutationKey(),
    mutationFn: (input: AddFlowExampleInput) =>
      orpc.flow.addExample.call(input),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.flow.key() });
    },
  });
}
