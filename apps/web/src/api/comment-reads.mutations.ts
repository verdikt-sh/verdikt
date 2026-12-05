import type { UnreadComments, UnreadCommentThread } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { unreadCommentsQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type ReadUpTo = { threadId: string; upTo: string };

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
      serialized: true,
      call: (input: ReadUpTo) => orpc.comment.markRead.call(input),
      apply: (unread: UnreadComments, { threadId, upTo }) =>
        without(
          unread,
          (thread) =>
            thread.threadId === threadId && thread.firstUnreadId <= upTo,
        ),
      revert: (_unread, { before }) => before,
    }),
  );
  const { mutate: markAllRead } = useMutation(
    optimisticMutation(queryClient, {
      queryKey,
      mutationKey: queryKey,
      serialized: true,
      call: (input: ReadScope) => orpc.comment.markAllRead.call(input),
      apply: (unread: UnreadComments, scope) => without(unread, inScope(scope)),
      revert: (_unread, { before }) => before,
    }),
  );
  const { mutate: markUnread } = useMutation({
    mutationKey: queryKey,
    mutationFn: (input: UnreadFrom) => orpc.comment.markUnread.call(input),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
  return { markRead, markUnread, markAllRead };
}
