import type {
  ScriptInput,
  ScriptName,
  ScriptRun,
  ScriptRunChange,
  StepScriptInput,
  StepScriptRun,
} from "@repo/sdk";
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { followedLog } from "~/lib/followed-log";
import { orpc } from "~/lib/host";
import { scriptRunQuery, stepScriptRunQuery } from "~/lib/host-queries";

type Follow = {
  queryClient: QueryClient;
  taskId: string;
  script: ScriptName;
  signal: AbortSignal;
};

function isLive(run: ScriptRun | undefined): boolean {
  return run?.state.status === "starting" || run?.state.status === "running";
}

function applied(run: ScriptRun, change: ScriptRunChange): ScriptRun {
  return {
    ...run,
    state: change.state ?? run.state,
    port: change.port ?? run.port,
    ...followedLog(run, change),
  };
}

async function follow({
  queryClient,
  taskId,
  script,
  signal,
}: Follow): Promise<void> {
  const { queryKey } = scriptRunQuery(taskId, script);
  const read = queryClient.getQueryData(queryKey);
  if (read === undefined) {
    return;
  }
  let followed = read;
  const changes = await orpc.script.watchRun.call(
    { taskId, script, after: followed.next },
    { signal },
  );
  for await (const change of changes) {
    if (signal.aborted) {
      return;
    }
    followed = applied(followed, change);
    if (queryClient.getQueryData(queryKey) === undefined) {
      continue;
    }
    const updatedAt =
      queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? Date.now();
    queryClient.setQueryData(queryKey, followed, { updatedAt });
  }
}

export function useScriptRun({
  taskId,
  script,
  enabled = true,
}: ScriptInput & { enabled?: boolean }) {
  const queryClient = useQueryClient();
  const query = useQuery({ ...scriptRunQuery(taskId, script), enabled });
  const live = isLive(query.data);
  const fetchedAt = query.dataUpdatedAt;
  useEffect(() => {
    if (!live || fetchedAt === 0) {
      return;
    }
    const stop = new AbortController();
    follow({ queryClient, taskId, script, signal: stop.signal }).catch(() => {
      if (!stop.signal.aborted) {
        void queryClient.invalidateQueries({
          queryKey: scriptRunQuery(taskId, script).queryKey,
        });
      }
    });
    return () => {
      stop.abort();
    };
  }, [live, fetchedAt, taskId, script, queryClient]);
  return query;
}

function stepApplied(
  step: StepScriptRun | null | undefined,
  change: StepScriptRun,
): StepScriptRun {
  if (step === null || step === undefined || step.id !== change.id) {
    return change;
  }
  return { ...change, log: followedLog(step.log, change.log) };
}

async function followStep({
  queryClient,
  input,
  signal,
}: {
  queryClient: QueryClient;
  input: StepScriptInput;
  signal: AbortSignal;
}): Promise<void> {
  const { queryKey } = stepScriptRunQuery(input);
  let followed = queryClient.getQueryData(queryKey);
  const after = followed?.status === "running" ? followed.log.next : 0;
  const changes = await orpc.script.watchStep.call(
    { ...input, after },
    { signal },
  );
  for await (const change of changes) {
    if (signal.aborted) {
      return;
    }
    followed = stepApplied(followed, change);
    const updatedAt =
      queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? Date.now();
    queryClient.setQueryData(queryKey, followed, { updatedAt });
  }
}

export function useStepMayHaveRun(
  { runId, seq }: Pick<StepScriptInput, "runId" | "seq">,
  { isScript }: { isScript: boolean },
): boolean {
  const query = useQuery({
    ...stepScriptRunQuery({ runId, seq, attempt: null }),
    enabled: isScript,
  });
  return isScript && (query.isError || (query.data ?? null) !== null);
}

export function useStepScriptRun(
  { runId, seq, attempt }: StepScriptInput,
  { stepRuns }: { stepRuns: boolean },
): {
  script: StepScriptRun | null;
  loading: boolean;
  failed: boolean;
} {
  const queryClient = useQueryClient();
  const query = useQuery(stepScriptRunQuery({ runId, seq, attempt }));
  const awaited = stepRuns && attempt === null;
  const live = awaited || query.data?.status === "running";
  const fetchedAt = query.dataUpdatedAt;
  useEffect(() => {
    if (!live || fetchedAt === 0) {
      return;
    }
    const stop = new AbortController();
    const input = { runId, seq, attempt };
    followStep({ queryClient, input, signal: stop.signal }).catch(() => {
      if (!stop.signal.aborted) {
        void queryClient.invalidateQueries({
          queryKey: stepScriptRunQuery(input).queryKey,
        });
      }
    });
    return () => {
      stop.abort();
    };
  }, [live, fetchedAt, runId, seq, attempt, queryClient]);
  return {
    script: query.data ?? null,
    loading: query.isPending,
    failed: query.isError,
  };
}
