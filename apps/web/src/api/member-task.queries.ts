import type {
  DocumentKind,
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

import { useShownSpace } from "~/hooks/use-current-organisation";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { memberTaskQuery } from "~/lib/host-queries";
import type { Space } from "~/lib/in-space";

export type MemberTask = NonNullable<MemberTaskView>;

type Followed = { taskId: string; space: Space };

type Follow = Followed & { queryClient: QueryClient; signal: AbortSignal };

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

async function follow({
  queryClient,
  taskId,
  space,
  signal,
}: Follow): Promise<void> {
  const { queryKey } = memberTaskQuery(taskId, space);
  const views = await orpc.team.watchTask.call(
    { taskId, after: 0, space: { orgId: space } },
    { signal },
  );
  for await (const view of views) {
    queryClient.setQueryData(queryKey, view);
    rereadMissingDocumentPaths(queryClient, taskId);
  }
}

function readStream(
  queryClient: QueryClient,
  { taskId, space }: Followed,
): () => void {
  const byTask = streams.get(queryClient) ?? new Map<string, Stream>();
  streams.set(queryClient, byTask);
  const key = `${space ?? "personal"}/${taskId}`;
  let stream = byTask.get(key);
  if (stream === undefined) {
    const stop = new AbortController();
    stream = { readers: 0, stop };
    byTask.set(key, stream);
    void followAgainOnce(queryClient, {
      name: "task of a member",
      signal: stop.signal,
      follow: (signal) => follow({ queryClient, taskId, space, signal }),
      rereads: memberTaskQuery(taskId, space).queryKey,
    });
  }
  const read = stream;
  read.readers += 1;
  return () => {
    read.readers -= 1;
    if (read.readers === 0) {
      read.stop.abort();
      byTask.delete(key);
    }
  };
}

export function useMemberTask(
  taskId: string,
  { follow: wanted }: { follow: boolean },
) {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  const space = useShownSpace().current;
  const query = useQuery(memberTaskQuery(taskId, space));
  const following = wanted && connection === "connected";
  useEffect(() => {
    if (!following) {
      return;
    }
    return readStream(queryClient, { taskId, space });
  }, [following, taskId, space, queryClient]);
  return query;
}

export function useMemberDocumentKind(
  taskId: string | null,
  path: string,
): DocumentKind | null {
  const space = useShownSpace().current;
  const { data } = useQuery<MemberTaskView, Error, DocumentKind | null>({
    ...(taskId === null ? NO_MEMBER_TASK : memberTaskQuery(taskId, space)),
    select: (view) =>
      view?.documents.find((document) => document.path === path)?.kind ?? null,
  });
  return data ?? null;
}
