import type { TestStepInput } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { stepTestQuery } from "~/lib/host-queries";

export function useTestStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.script.testStep.mutationKey(),
    mutationFn: (input: TestStepInput) => orpc.script.testStep.call(input),
    onSuccess: (test, { flowId, stepId }) => {
      queryClient.setQueryData(stepTestQuery({ flowId, stepId }).queryKey, {
        test,
      });
    },
  });
}
