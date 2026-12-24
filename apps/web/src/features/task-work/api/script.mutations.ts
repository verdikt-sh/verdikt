import type { ScriptInput, ScriptRun, TrustScriptInput } from "@repo/sdk";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { scriptRunQuery } from "~/lib/host-queries";

function keep(queryClient: QueryClient, run: ScriptRun): void {
  queryClient.setQueryData(
    scriptRunQuery(run.taskId, run.script).queryKey,
    run,
  );
}

export function useRunScript() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.script.run.mutationKey(),
    mutationFn: (input: ScriptInput) => orpc.script.run.call(input),
    onSuccess: (run) => {
      keep(queryClient, run);
    },
  });
}

export function useStopScript() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.script.stop.mutationKey(),
    mutationFn: (input: ScriptInput) => orpc.script.stop.call(input),
    onSuccess: (run) => {
      keep(queryClient, run);
    },
  });
}

export function useTrustScript() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.script.trust.mutationKey(),
    mutationFn: (input: TrustScriptInput) => orpc.script.trust.call(input),
    onSuccess: (run) => {
      keep(queryClient, run);
    },
  });
}

export function useDeclineScript() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.script.decline.mutationKey(),
    mutationFn: (input: ScriptInput) => orpc.script.decline.call(input),
    onSuccess: (run) => {
      keep(queryClient, run);
    },
  });
}
