import type {
  CommentAuthor,
  CommentThread,
  OpenCommentCounts,
  UnreadComments,
  UnreadCommentThread,
} from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { useAnyConnection } from "~/api/server.queries";
import { resolvedThreads, visibleThreads } from "~/lib/comment-threads";
import {
  commentAuthorQuery,
  commentThreadsQuery,
  openCommentCountsQuery,
  unreadCommentsQuery,
} from "~/lib/host-queries";

const NO_COUNTS: ReadonlyMap<string, number> = new Map();

const NO_THREADS: readonly CommentThread[] = [];

const NO_THREAD_IDS: ReadonlySet<string> = new Set();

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
  const connected = useAnyConnection();
  const author = useCommentAuthor();
  return connected === false && author !== null ? author.id : null;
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

function useUnread<T>(select: (unread: UnreadComments) => T, empty: T): T {
  return useQuery({ ...unreadCommentsQuery(), select }).data ?? empty;
}

function unreadIn(
  threads: readonly UnreadCommentThread[],
  keep: (thread: UnreadCommentThread) => boolean,
): number {
  return threads.reduce(
    (sum, thread) => (keep(thread) ? sum + thread.unread : sum),
    0,
  );
}

export function useTaskUnreadComments(taskId: string): number {
  return useUnread(
    ({ threads }) => unreadIn(threads, (thread) => thread.taskId === taskId),
    0,
  );
}

export function useDocumentUnreadComments(
  taskId: string,
  path: string,
): number {
  return useUnread(
    ({ threads }) =>
      unreadIn(
        threads,
        (thread) => thread.taskId === taskId && thread.path === path,
      ),
    0,
  );
}

export function useUnreadCommentsByPath(
  taskId: string,
): ReadonlyMap<string, number> {
  return useUnread(({ threads }) => {
    const byPath = new Map<string, number>();
    for (const thread of threads) {
      if (thread.taskId === taskId) {
        byPath.set(thread.path, (byPath.get(thread.path) ?? 0) + thread.unread);
      }
    }
    return byPath;
  }, NO_COUNTS);
}

export function useUnreadCommentsByTask(): ReadonlyMap<string, number> {
  return useUnread(({ threads }) => {
    const byTask = new Map<string, number>();
    for (const thread of threads) {
      byTask.set(
        thread.taskId,
        (byTask.get(thread.taskId) ?? 0) + thread.unread,
      );
    }
    return byTask;
  }, NO_COUNTS);
}

export function useUnreadThreadIds(
  taskId: string,
  path: string,
): ReadonlySet<string> {
  return useUnread(
    ({ threads }) =>
      new Set(
        threads
          .filter((thread) => thread.taskId === taskId && thread.path === path)
          .map((thread) => thread.threadId),
      ),
    NO_THREAD_IDS,
  );
}

export function useUnreadThread(threadId: string): UnreadCommentThread | null {
  return useUnread(
    ({ threads }) =>
      threads.find((thread) => thread.threadId === threadId) ?? null,
    null,
  );
}
