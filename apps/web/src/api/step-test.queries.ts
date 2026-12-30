import type { StepTest, StepTestTarget } from "@repo/sdk";
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { useShownSpace } from "~/hooks/use-current-organisation";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { stepTestPreparedQuery, stepTestQuery } from "~/lib/host-queries";

async function follow({
  queryClient,
  target,
  signal,
}: {
  queryClient: QueryClient;
  target: StepTestTarget;
  signal: AbortSignal;
}): Promise<void> {
  const { queryKey } = stepTestQuery(target);
  const views = await orpc.script.watchStepTest.call(target, { signal });
  for await (const view of views) {
    queryClient.setQueryData(queryKey, { test: view });
  }
}

export function useStepTest({ flowId, stepId }: StepTestTarget): {
  test: StepTest | null;
} {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  const test = useQuery(stepTestQuery({ flowId, stepId })).data?.test ?? null;
  const following = test?.status === "running" && connection === "connected";
  useEffect(() => {
    if (!following) {
      return;
    }
    const stop = new AbortController();
    const target = { flowId, stepId };
    void followAgainOnce(queryClient, {
      name: "step test",
      signal: stop.signal,
      follow: (signal) => follow({ queryClient, target, signal }),
      rereads: stepTestQuery(target).queryKey,
    });
    return () => {
      stop.abort();
    };
  }, [following, flowId, stepId, queryClient]);
  return { test };
}

export function useStepTestPrepared(target: StepTestTarget) {
  const { current } = useShownSpace();
  return useQuery(stepTestPreparedQuery(target, current));
}
