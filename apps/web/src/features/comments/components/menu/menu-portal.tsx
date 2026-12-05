import { createPortal } from "react-dom";

import { useCommentReads } from "~/api/comment-reads.mutations";
import {
  useCommentAuthor,
  useResolvedThreads,
  useUnreadThreadIds,
} from "~/api/comment.queries";
import type { CommentSurface } from "~/components/app-shell/comment-surface";
import { CommentsMenu } from "~/features/comments/components/menu/comments-menu";
import { useCopyAll } from "~/features/comments/hooks/use-copy-all";
import { useReopenThread } from "~/features/comments/hooks/use-reopen-thread";
import { useSurfaceThreads } from "~/features/comments/hooks/use-surface-threads";
import type { CommentWrites } from "~/features/comments/hooks/use-thread-card";
import {
  useCommentViewActions,
  useSelectedThread,
} from "~/hooks/use-comment-view";
import { useNow } from "~/hooks/use-now";

type MenuPortalProps = {
  surface: CommentSurface;
  writes: CommentWrites;
};

export function MenuPortal({ surface, writes }: MenuPortalProps) {
  const { threads, outdated, outdatedIds } = useSurfaceThreads(surface);
  const resolved = useResolvedThreads(surface.taskId, surface.path);
  const selected = useSelectedThread(surface.key);
  const unread = useUnreadThreadIds(surface.taskId, surface.path);
  const author = useCommentAuthor();
  const { markUnread, markAllRead } = useCommentReads();
  const { select } = useCommentViewActions();
  const copyAll = useCopyAll(surface);
  const reopen = useReopenThread({
    surface,
    writes,
    onReopened: surface.closeMenu,
  });
  const now = useNow();
  if (surface.menu === null) return null;
  return createPortal(
    <CommentsMenu
      open={threads.filter(({ id }) => !outdatedIds.has(id))}
      outdated={outdated}
      resolved={resolved}
      selected={selected}
      unread={unread}
      authorId={author?.id ?? null}
      now={now}
      onChoose={(thread) => {
        select(surface.key, thread.id);
        surface.closeMenu();
      }}
      onMarkUnread={(thread, commentId) => {
        markUnread({ threadId: thread.id, commentId });
      }}
      onMarkAllRead={() => {
        markAllRead({ taskId: surface.taskId, path: surface.path });
      }}
      onReopen={reopen}
      onCopyAll={() => {
        surface.closeMenu();
        copyAll();
      }}
    />,
    surface.menu,
  );
}
