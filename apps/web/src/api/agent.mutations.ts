import {
  useMutation,
  type UseMutationResult,
  useQueryClient,
} from "@tanstack/react-query";

import { lookForMissingAgents } from "~/lib/agent-queries";

export function useLookForMissingAgents(): UseMutationResult<
  void,
  Error,
  void
> {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: () => lookForMissingAgents(queryClient) });
}
