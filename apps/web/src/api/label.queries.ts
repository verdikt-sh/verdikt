import type {
  LabelledTask,
  LabelledTasks,
  LabelNow,
  UsedLabel,
} from "@repo/sdk";
import {
  type QueryClient,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { useServer } from "~/api/server.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";
import type { Space } from "~/lib/in-space";
import { taskLabelsQuery, usedLabelsQuery } from "~/lib/label-queries";

export interface TaskLabels extends LabelledTask {
  space: Space;
}

interface LabelPlace {
  space: Space;
  mine: boolean;
}

interface LabelsRead {
  place: LabelPlace | null;
  listed: LabelledTask | null | undefined;
  failed: boolean;
}

export interface TaskLabelsRead {
  state: "loading" | "failed" | "read";
  task: TaskLabels | null;
}

export type LabelsByTask = ReadonlyMap<string, LabelledTask["labels"]>;

function useLabelPlace(taskId: string | null): {
  place: LabelPlace | null;
  failed: boolean;
} {
  const shown = useShownSpace();
  const { data: own, isError } = useQuery({
    ...taskListQuery(),
    refetchOnMount: false,
    select: ({ tasks }) => {
      const task = tasks.find(({ id }) => id === taskId);
      return task === undefined
        ? null
        : { space: task.orgId, mine: task.pickedUp === null };
    },
  });
  if (own === undefined || (own === null && shown.isPending)) {
    return { place: null, failed: isError };
  }
  return {
    place: own ?? { space: shown.current, mine: false },
    failed: false,
  };
}

function useLabelsRead(taskId: string | null): LabelsRead {
  const { place, failed } = useLabelPlace(taskId);
  const { data, isError } = useQuery({
    ...taskLabelsQuery(place?.space ?? null),
    enabled: place !== null,
    refetchOnMount: false,
    select: ({ tasks }) => tasks.find((task) => task.taskId === taskId) ?? null,
  });
  return place === null
    ? { place, listed: undefined, failed }
    : { place, listed: data, failed: isError };
}

export function useTaskLabelsRead(taskId: string | null): TaskLabelsRead {
  const { place, listed, failed } = useLabelsRead(taskId);
  if (taskId === null) {
    return { state: "read", task: null };
  }
  if (place === null || listed === undefined) {
    return { state: failed ? "failed" : "loading", task: null };
  }
  const { space, mine } = place;
  if (listed !== null) {
    return { state: "read", task: { ...listed, space } };
  }
  return {
    state: "read",
    task: mine
      ? {
          taskId,
          editable: true,
          nameable: space === null,
          labels: [],
          space,
        }
      : null,
  };
}

export function useTaskLabels(taskId: string | null): TaskLabels | null {
  return useTaskLabelsRead(taskId).task;
}

export function useArchivedTaskLabels({
  id,
  orgId,
}: {
  id: string;
  orgId: Space;
}): TaskLabelsRead {
  const { data, isError } = useQuery({
    ...taskLabelsQuery(orgId),
    select: ({ tasks }) => tasks.find(({ taskId }) => taskId === id) ?? null,
  });
  if (data === undefined) {
    return { state: isError ? "failed" : "loading", task: null };
  }
  return {
    state: "read",
    task:
      data === null
        ? null
        : { ...data, editable: false, nameable: false, space: orgId },
  };
}

function labelsByTask(
  spaces: readonly { data: LabelledTasks | undefined }[],
): LabelsByTask {
  return new Map(
    spaces.flatMap(({ data }) =>
      (data?.tasks ?? []).flatMap(({ taskId, labels }) =>
        labels.length === 0 ? [] : [[taskId, labels] as const],
      ),
    ),
  );
}

export function useLabelsByTask(): LabelsByTask {
  const connections = useServer().data?.connections ?? [];
  return useQueries({
    queries: [null, ...connections.map(({ orgId }) => orgId)].map((space) =>
      taskLabelsQuery(space),
    ),
    combine: labelsByTask,
  });
}

export function useUsedLabels(space: Space): readonly UsedLabel[] | null {
  const { data } = useQuery({
    ...usedLabelsQuery(space),
    refetchOnMount: false,
    select: ({ labels }) => labels,
  });
  return data ?? null;
}

export function useRenamedLabels(space: Space): readonly LabelNow[] | null {
  const { data } = useQuery({
    ...usedLabelsQuery(space),
    refetchOnMount: false,
    select: ({ renamed }) => renamed,
  });
  return data ?? null;
}

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.label.watchChanges.call(undefined, { signal });
  for await (const { revision } of changes) {
    const saving =
      queryClient.isMutating({ mutationKey: orpc.label.key() }) > 0;
    if (revision >= 0) {
      void queryClient.invalidateQueries({ queryKey: orpc.cost.report.key() });
      void queryClient.invalidateQueries({
        queryKey: orpc.cost.choices.key(),
      });
      void queryClient.invalidateQueries({
        queryKey: orpc.flow.runAgainView.key(),
      });
    }
    if (revision >= 0 && !saving) {
      void queryClient.invalidateQueries({ queryKey: orpc.label.key() });
    }
  }
}

export function useLabelFeed(): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "label changes",
      signal: stop.signal,
      follow: (signal) => follow(queryClient, signal),
      rereads: orpc.label.key(),
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}

export function useReadLabelsOfUnlistedTask(taskId: string | null): void {
  const queryClient = useQueryClient();
  const { place, listed } = useLabelsRead(taskId);
  const space = place?.space ?? null;
  const unlisted = listed === null ? taskId : null;
  useEffect(() => {
    if (unlisted !== null) {
      void queryClient.invalidateQueries({
        queryKey: taskLabelsQuery(space).queryKey,
      });
    }
  }, [queryClient, space, unlisted]);
}
