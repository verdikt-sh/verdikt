import type { UnreadComments, UnreadCommentThread } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { unreadCommentsQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type ReadUpTo = { taskId: string; threadId: string; upTo: string };

type UnreadFrom = { threadId: string; commentId: string };

type ReadScope = { taskId: string; path: string | null };

type CommentReads = {
  markRead: (read: ReadUpTo) => void;
  markUnread: (unread: UnreadFrom) => void;
  markAllRead: (scope: ReadScope) => void;
};

function without(
  unread: UnreadComments,
  read: (thread: UnreadCommentThread) => boolean,
): UnreadComments {
  return { threads: unread.threads.filter((thread) => !read(thread)) };
}

function withBack(
  unread: UnreadComments,
  {
    before,
    read,
  }: { before: UnreadComments; read: (thread: UnreadCommentThread) => boolean },
): UnreadComments {
  const shown = new Set(unread.threads.map(({ threadId }) => threadId));
  return {
    threads: [
      ...unread.threads,
      ...before.threads.filter(
        (thread) => read(thread) && !shown.has(thread.threadId),
      ),
    ],
  };
}

function readUpTo({ threadId, upTo }: ReadUpTo) {
  return (thread: UnreadCommentThread): boolean =>
    thread.threadId === threadId && thread.firstUnreadId <= upTo;
}

function inScope({ taskId, path }: ReadScope) {
  return (thread: UnreadCommentThread): boolean =>
    thread.taskId === taskId && (path === null || thread.path === path);
}

export function useCommentReads(): CommentReads {
  const queryClient = useQueryClient();
  const { queryKey } = unreadCommentsQuery();
  const { mutate: markRead } = useMutation(
    optimisticMutation(queryClient, {
      queryKey,
      mutationKey: queryKey,
      serializedBy: ({ taskId }) => taskId,
      call: ({ threadId, upTo }: ReadUpTo) =>
        orpc.comment.markRead.call({ threadId, upTo }),
      apply: (unread: UnreadComments, input) =>
        without(unread, readUpTo(input)),
      revert: (unread, { input, before }) =>
        withBack(unread, { before, read: readUpTo(input) }),
    }),
  );
  const { mutate: markAllRead } = useMutation(
    optimisticMutation(queryClient, {
      queryKey,
      mutationKey: queryKey,
      serializedBy: ({ taskId }) => taskId,
      call: (input: ReadScope) => orpc.comment.markAllRead.call(input),
      apply: (unread: UnreadComments, scope) => without(unread, inScope(scope)),
      revert: (unread, { input, before }) =>
        withBack(unread, { before, read: inScope(input) }),
    }),
  );
  const { mutate: markUnread } = useMutation({
    mutationKey: queryKey,
    mutationFn: (input: UnreadFrom) => orpc.comment.markUnread.call(input),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
  return { markRead, markUnread, markAllRead };
}
