import type {
  DocumentKind,
  MemberDocument,
  MemberDocumentCopyState,
  MemberDocumentPath,
  MemberTaskView,
} from "@repo/sdk";
import {
  type QueryClient,
  queryOptions,
  skipToken,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { memberTaskQuery } from "~/lib/host-queries";

export type MemberTask = NonNullable<MemberTaskView>;

type Follow = { queryClient: QueryClient; taskId: string; signal: AbortSignal };

type Stream = { readers: number; stop: AbortController };

const NO_MEMBER_TASK = queryOptions<MemberTaskView>({
  queryKey: ["member-task", "none"],
  queryFn: skipToken,
});

const streams = new WeakMap<QueryClient, Map<string, Stream>>();

function rereadMissingDocumentPaths(
  queryClient: QueryClient,
  taskId: string,
): void {
  const answers = queryClient.getQueriesData<MemberDocumentPath>({
    queryKey: orpc.team.documentPath.key({ input: { taskId } }),
  });
  for (const [queryKey, answer] of answers) {
    if (answer?.path === null) {
      void queryClient.invalidateQueries({ queryKey, exact: true });
    }
  }
}

async function follow({ queryClient, taskId, signal }: Follow): Promise<void> {
  const { queryKey } = memberTaskQuery(taskId);
  const views = await orpc.team.watchTask.call(
    { taskId, after: 0 },
    { signal },
  );
  for await (const view of views) {
    queryClient.setQueryData(queryKey, view);
    rereadMissingDocumentPaths(queryClient, taskId);
  }
}

function readStream(queryClient: QueryClient, taskId: string): () => void {
  const byTask = streams.get(queryClient) ?? new Map<string, Stream>();
  streams.set(queryClient, byTask);
  let stream = byTask.get(taskId);
  if (stream === undefined) {
    const stop = new AbortController();
    stream = { readers: 0, stop };
    byTask.set(taskId, stream);
    void followAgainOnce(queryClient, {
      name: "task of a member",
      signal: stop.signal,
      follow: (signal) => follow({ queryClient, taskId, signal }),
      rereads: memberTaskQuery(taskId).queryKey,
    });
  }
  const read = stream;
  read.readers += 1;
  return () => {
    read.readers -= 1;
    if (read.readers === 0) {
      read.stop.abort();
      byTask.delete(taskId);
    }
  };
}

export function useMemberTask(
  taskId: string,
  { follow: wanted }: { follow: boolean },
) {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  const query = useQuery(memberTaskQuery(taskId));
  const following = wanted && connection === "connected";
  useEffect(() => {
    if (!following) {
      return;
    }
    return readStream(queryClient, taskId);
  }, [following, taskId, queryClient]);
  return query;
}

function useMemberDocument(
  taskId: string | null,
  path: string,
): MemberDocument | null {
  const { data } = useQuery<MemberTaskView, Error, MemberDocument | null>({
    ...(taskId === null ? NO_MEMBER_TASK : memberTaskQuery(taskId)),
    select: (view) =>
      view?.documents.find((document) => document.path === path) ?? null,
  });
  return data ?? null;
}

export function useMemberDocumentKind(
  taskId: string | null,
  path: string,
): DocumentKind | null {
  return useMemberDocument(taskId, path)?.kind ?? null;
}

export function useMemberDocumentKeeping(
  taskId: string | null,
  path: string,
): MemberDocumentCopyState | null {
  return useMemberDocument(taskId, path)?.keeping ?? null;
}
