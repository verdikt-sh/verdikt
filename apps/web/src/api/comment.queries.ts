import type {
  CommentAuthor,
  CommentThread,
  OpenCommentCounts,
} from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { resolvedThreads, visibleThreads } from "~/lib/comment-threads";
import {
  commentAuthorQuery,
  commentThreadsQuery,
  openCommentCountsQuery,
  syncModeQuery,
} from "~/lib/host-queries";

const NO_COUNTS: ReadonlyMap<string, number> = new Map();

const NO_THREADS: readonly CommentThread[] = [];

function countsByPath(result: OpenCommentCounts): ReadonlyMap<string, number> {
  return new Map(result.counts.map(({ path, open }) => [path, open]));
}

export function useOpenCommentCounts(
  taskId: string,
  { enabled = true }: { enabled?: boolean } = {},
): ReadonlyMap<string, number> {
  const query = useQuery({
    ...openCommentCountsQuery(taskId),
    select: countsByPath,
    enabled,
  });
  return query.data ?? NO_COUNTS;
}

function useSoloAuthor(): string | null {
  const mode = useQuery(syncModeQuery()).data?.mode;
  const author = useCommentAuthor();
  return mode === "solo" && author !== null ? author.id : null;
}

export function useCommentThreads(
  taskId: string,
  path: string,
): readonly CommentThread[] {
  const mine = useSoloAuthor();
  const query = useQuery({
    ...commentThreadsQuery(taskId, path),
    select: (list) => visibleThreads(list, mine),
  });
  return query.data ?? NO_THREADS;
}

export function useResolvedThreads(
  taskId: string,
  path: string,
): readonly CommentThread[] {
  const mine = useSoloAuthor();
  const query = useQuery({
    ...commentThreadsQuery(taskId, path),
    select: (list) => resolvedThreads(list, mine),
  });
  return query.data ?? NO_THREADS;
}

export function useCommentAuthor(): CommentAuthor | null {
  return useQuery(commentAuthorQuery()).data ?? null;
}
