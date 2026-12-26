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

import { orpc } from "~/lib/host";
import { scriptRunQuery, stepScriptRunQuery } from "~/lib/host-queries";

const KEPT_LINES = 5000;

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
  const fresh = change.lines.filter((line) => line.n >= run.next);
  const joined = fresh.length === 0 ? run.lines : [...run.lines, ...fresh];
  const lines = joined.length > KEPT_LINES ? joined.slice(-KEPT_LINES) : joined;
  const next = Math.max(run.next, change.next);
  return {
    ...run,
    state: change.state ?? run.state,
    port: change.port ?? run.port,
    lines,
    dropped: Math.max(change.dropped, lines[0]?.n ?? next),
    next,
  };
}

async function follow({
  queryClient,
  taskId,
  script,
  signal,
}: Follow): Promise<void> {
  const { queryKey } = scriptRunQuery(taskId, script);
  const after = queryClient.getQueryData(queryKey)?.next ?? 0;
  const changes = await orpc.script.watchRun.call(
    { taskId, script, after },
    { signal },
  );
  for await (const change of changes) {
    const updatedAt =
      queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? Date.now();
    queryClient.setQueryData(
      queryKey,
      (run) => (run === undefined ? run : applied(run, change)),
      { updatedAt },
    );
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
  const fresh = change.log.lines.filter((line) => line.n >= step.log.next);
  const joined = [...step.log.lines, ...fresh];
  const lines = joined.length > KEPT_LINES ? joined.slice(-KEPT_LINES) : joined;
  const next = Math.max(step.log.next, change.log.next);
  return {
    ...change,
    log: {
      lines,
      dropped: Math.max(change.log.dropped, lines[0]?.n ?? next),
      next,
    },
  };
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
  const read = queryClient.getQueryData(queryKey);
  const after = read?.status === "running" ? read.log.next : 0;
  const changes = await orpc.script.watchStep.call(
    { ...input, after },
    { signal },
  );
  for await (const change of changes) {
    const updatedAt =
      queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? Date.now();
    queryClient.setQueryData(queryKey, (step) => stepApplied(step, change), {
      updatedAt,
    });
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
