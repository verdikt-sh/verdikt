import type {
  FindLaunchScriptInput,
  FlowChangesInput,
  FlowChangesRead,
  FlowDetail,
  FlowGroup,
  FlowRun,
  FlowRunStepRead,
  FlowSummary,
  LaunchFrom,
  ListedLocalFile,
  RunAgainFrom,
  RunAgainView,
  StepsOfRunRead,
  StepTarget,
  SuggestAnswer,
  SubFlowRun,
  SuggestInput,
  TaskRun,
  WorkflowPhase,
} from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/exception-codes";
import {
  keepPreviousData,
  type QueryClient,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { useHostFeed } from "~/hooks/use-host-feed";
import { hasLocalCopy } from "~/lib/flow-launch-from";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import {
  flowGroupsQuery,
  flowListQuery,
  flowChangesQuery,
  flowDeletionQuery,
  flowQuery,
  flowRunQuery,
  flowRunStepQuery,
  flowSuggestQuery,
  launchScriptQuery,
  runAgainQuery,
  stepsOfRunQuery,
  taskListQuery,
  taskRunsQuery,
  workflowPhasesQuery,
} from "~/lib/host-queries";
import { movedRunRounds } from "~/lib/moved-runs";
import { rereadEvenIfPreloading } from "~/lib/reread";
import { type Rounds, roundsOf } from "~/lib/rounds";
import {
  AT_DEFAULT,
  type FlowReadOptions,
  type StartAsk,
} from "~/lib/start-ask";
import { subFlowAt } from "~/lib/step-runs";
import type { WorkflowStepShown } from "~/lib/workflow-status";

type FlowRunAt = {
  run: FlowRun | null;
  next: StepTarget | null | undefined;
};

const NO_RUNS: readonly TaskRun[] = [];
const NO_PHASES: readonly WorkflowPhase[] = [];
const NO_STEP: WorkflowStepShown = { runId: "", seq: 0, running: false };

export function useFlows(
  repoId: string | null,
  start: StartAsk = AT_DEFAULT,
): {
  flows: FlowSummary[];
  listed: boolean;
  loading: boolean;
  reading: boolean;
  failed: boolean;
  branchGone: boolean;
  reread: () => void;
} {
  const query = useQuery({
    ...flowListQuery(repoId, start),
    retryOnMount: false,
  });
  const branchGone = exceptionCodeOf(query.error) === "REPO.BRANCH_GONE";
  return {
    flows: branchGone ? [] : (query.data?.flows ?? []),
    listed: query.data !== undefined,
    loading: repoId !== null && query.isPending,
    reading: query.isFetching,
    failed: query.isError,
    branchGone,
    reread: () => {
      if (repoId !== null) {
        void query.refetch();
      }
    },
  };
}

export function useLaunchScript(at: FindLaunchScriptInput | null): {
  found: boolean | null;
  failed: boolean;
  reread: () => void;
} {
  const query = useQuery({ ...launchScriptQuery(at), retryOnMount: false });
  return {
    found: query.isError ? null : (query.data?.found ?? null),
    failed:
      query.isError && exceptionCodeOf(query.error) !== "REPO.BRANCH_GONE",
    reread: () => {
      void query.refetch();
    },
  };
}

export function useFlowGroups(): {
  groups: FlowGroup[] | null;
  failed: boolean;
  reread: () => void;
} {
  const query = useQuery(flowGroupsQuery());
  return {
    groups: query.data?.groups ?? null,
    failed: query.isError,
    reread: () => {
      void query.refetch();
    },
  };
}

export function useFlow(
  id: string | null,
  options: FlowReadOptions = {},
): {
  flow: FlowDetail | null;
  loading: boolean;
  failed: boolean;
} {
  const query = useQuery({
    ...flowQuery(id ?? "", options),
    enabled: id !== null,
  });
  return {
    flow: query.data ?? null,
    loading: id !== null && query.isPending,
    failed: query.isError,
  };
}

function versionsOf(flow: FlowSummary): LaunchFrom[] {
  return hasLocalCopy(flow) ? ["base", "local"] : ["base"];
}

async function preloadFlows(
  queryClient: QueryClient,
  {
    flows,
    startRef,
    signal,
  }: {
    flows: readonly FlowSummary[];
    startRef: string | null;
    signal: AbortSignal;
  },
): Promise<void> {
  for (const flow of flows) {
    for (const from of versionsOf(flow)) {
      if (signal.aborted) {
        return;
      }
      await queryClient
        .query(flowQuery(flow.id, { from, start: { startRef, taskId: null } }))
        .catch(() => null);
    }
  }
}

export function usePreloadedFlows(
  flows: readonly FlowSummary[],
  startRef: string | null = null,
): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    const stop = new AbortController();
    void preloadFlows(queryClient, { flows, startRef, signal: stop.signal });
    return () => {
      stop.abort();
    };
  }, [flows, startRef, queryClient]);
}

export function useFlowDeletion({
  id,
  deletable,
}: Pick<FlowDetail, "id" | "deletable">): ListedLocalFile[] | null {
  const read = useQuery({ ...flowDeletionQuery(id), enabled: deletable });
  return read.data?.files ?? null;
}

export function useFlowChanges(input: FlowChangesInput): {
  changes: FlowChangesRead;
  loading: boolean;
  failed: boolean;
} {
  const query = useQuery(flowChangesQuery(input));
  return {
    changes: query.data ?? null,
    loading: query.isPending,
    failed: query.isError,
  };
}

export function useSuggestions(input: SuggestInput | null): {
  answer: SuggestAnswer | null;
  loading: boolean;
} {
  const query = useQuery(flowSuggestQuery(input));
  return { answer: query.data?.answer ?? null, loading: query.isFetching };
}

export function useKeptSuggestions(
  input: SuggestInput | null,
): SuggestAnswer | null {
  return (
    useQuery({ ...flowSuggestQuery(input), enabled: false }).data?.answer ??
    null
  );
}

export function useFlowRun(sessionId: string | null): FlowRun | null {
  return (
    useQuery({ ...flowRunQuery(sessionId ?? ""), enabled: sessionId !== null })
      .data ?? null
  );
}

export function useFlowRunStep({
  runId,
  seq,
}: {
  runId: string;
  seq: number;
}): { step: FlowRunStepRead; loading: boolean; failed: boolean } {
  const query = useQuery(flowRunStepQuery(runId, seq));
  return {
    step: query.data ?? null,
    loading: query.isPending,
    failed: query.isError,
  };
}

export function useRunAgainView(
  runId: string,
  from: RunAgainFrom | null,
): { view: RunAgainView | null; failed: boolean } {
  const query = useQuery({
    ...runAgainQuery(runId, from),
    placeholderData: keepPreviousData,
  });
  return { view: query.data ?? null, failed: query.isError };
}

export function useRunsOfTask(taskId: string): {
  runs: readonly TaskRun[] | null;
  failed: boolean;
} {
  const query = useQuery(taskRunsQuery([taskId]));
  return { runs: query.data?.runs ?? null, failed: query.isError };
}

export function useTaskRunsRead(
  taskIds: readonly string[],
): readonly TaskRun[] | null {
  return (
    useQuery({ ...taskRunsQuery(taskIds), enabled: taskIds.length > 0 }).data
      ?.runs ?? null
  );
}

export function useTaskRuns(taskIds: readonly string[]): readonly TaskRun[] {
  return useTaskRunsRead(taskIds) ?? NO_RUNS;
}

export function useListedTaskRuns(
  taskIds: readonly string[],
): readonly TaskRun[] {
  const { data, isPlaceholderData } = useQuery({
    ...taskRunsQuery(taskIds.toSorted()),
    enabled: taskIds.length > 0,
    placeholderData: keepPreviousData,
  });
  const runs = data?.runs ?? NO_RUNS;
  return isPlaceholderData
    ? runs.filter(({ taskId }) => taskIds.includes(taskId))
    : runs;
}

export function useSubFlowOf({
  taskId,
  runId,
  seq,
}: {
  taskId: string;
  runId: string;
  seq: number;
}): { sub: SubFlowRun | null; loading: boolean } {
  const query = useQuery(taskRunsQuery([taskId]));
  const steps =
    query.data?.runs.find((run) => run.runId === runId)?.steps ?? [];
  return { sub: subFlowAt(steps, seq), loading: query.isPending };
}

export function useStepsOfRun(runId: string): {
  steps: StepsOfRunRead;
  loading: boolean;
  failed: boolean;
} {
  const query = useQuery(stepsOfRunQuery(runId));
  return {
    steps: query.data ?? null,
    loading: query.isPending,
    failed: query.isError,
  };
}

export function useStepsOfRuns(
  runIds: readonly string[],
): readonly StepsOfRunRead[] {
  return useQueries({
    queries: runIds.map((runId) => stepsOfRunQuery(runId)),
  }).map((result) => result.data ?? null);
}

export function useWorkflowPhases(
  step: WorkflowStepShown | null,
): readonly WorkflowPhase[] {
  return (
    useQuery({
      ...workflowPhasesQuery(step ?? NO_STEP),
      enabled: step !== null,
    }).data?.phases ?? NO_PHASES
  );
}

export function useWorkflowPhasesOf(
  steps: readonly WorkflowStepShown[],
): (step: { runId: string; seq: number }) => readonly WorkflowPhase[] {
  const read = useQueries({
    queries: steps.map((step) => workflowPhasesQuery(step)),
  });
  return ({ runId, seq }) => {
    const at = steps.findIndex(
      (step) => step.runId === runId && step.seq === seq,
    );
    return read[at]?.data?.phases ?? NO_PHASES;
  };
}

function flowRunAt(
  run: FlowRun | null,
  query: {
    isFetching: boolean;
    isStale: boolean;
    isFetchedAfterMount: boolean;
    isError: boolean;
  },
): FlowRunAt {
  const current =
    !query.isFetching &&
    !query.isError &&
    (!query.isStale || query.isFetchedAfterMount);
  return { run, next: run === null || !current ? undefined : run.next };
}

export function useFlowRunAt(target: StepTarget): FlowRunAt {
  const bySession = useQuery({
    ...flowRunQuery(target.kind === "session" ? target.sessionId : ""),
    enabled: target.kind === "session",
  });
  const byStep = useQuery({
    ...flowRunStepQuery(
      target.kind === "step" ? target.runId : "",
      target.kind === "step" ? target.seq : 0,
    ),
    enabled: target.kind === "step",
  });
  return target.kind === "session"
    ? flowRunAt(bySession.data ?? null, bySession)
    : flowRunAt(byStep.data?.run ?? null, byStep);
}

function rereadsOfRun(
  queryClient: QueryClient,
  { runs, signal }: { runs: Rounds; signal: AbortSignal },
): Rounds {
  const others = [
    orpc.flow.run.key(),
    orpc.flow.runStep.key(),
    orpc.flow.stepsOfRun.key(),
    orpc.script.runs.key(),
    orpc.script.step.key(),
    orpc.variant.key(),
    orpc.checkpoint.runCodes.key(),
    orpc.checkpoint.runCodeCounts.key(),
  ].map((queryKey) => () => queryClient.invalidateQueries({ queryKey }));
  const rereads = [runs, ...others.map((reread) => roundsOf(reread, signal))];
  return roundsOf(async () => {
    await queryClient.invalidateQueries({ queryKey: taskListQuery().queryKey });
    for (const reread of rereads) {
      reread.ask();
    }
  }, signal);
}

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.flow.watchRuns.call(undefined, { signal });
  const runs = movedRunRounds(queryClient, signal);
  const rounds = rereadsOfRun(queryClient, { runs, signal });
  try {
    for (;;) {
      const change = await changes.next();
      if (change.done === true) {
        break;
      }
      runs.add(change.value);
      rounds.ask();
    }
  } finally {
    runs.leave();
    await rounds.settled();
  }
}

export function useFlowRunFeed(): void {
  const queryClient = useQueryClient();
  useHostFeed({
    name: "flow runs",
    follow: (signal) => follow(queryClient, signal),
    rereads: orpc.flow.key(),
  });
}

function rereadCatalog(queryClient: QueryClient): void {
  for (const queryKey of [
    orpc.flow.groups.key(),
    orpc.flow.get.key(),
    orpc.flow.changes.key(),
    orpc.flow.deletion.key(),
    orpc.flow.list.key(),
    orpc.flow.findLaunchScript.key(),
    orpc.flow.runAgainView.key(),
    orpc.skill.list.key(),
  ]) {
    void rereadEvenIfPreloading(queryClient, queryKey);
  }
}

async function followCatalog(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.flow.watchCatalog.call(undefined, { signal });
  for (;;) {
    const change = await changes.next();
    if (change.done === true) {
      return;
    }
    rereadCatalog(queryClient);
  }
}

export function useFlowCatalogFeed(): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "flow catalog",
      signal: stop.signal,
      follow: (signal) => followCatalog(queryClient, signal),
      rereads: orpc.flow.key(),
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}
