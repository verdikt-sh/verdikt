import type { CommentThread } from "@repo/sdk";

import type { CommentSurface } from "~/components/app-shell/comment-surface";
import type { CommentWrites } from "~/features/comments/hooks/use-thread-card";
import { useCommentViewActions } from "~/hooks/use-comment-view";
import { notifyFailure } from "~/lib/notify";

export function useReopenThread({
  surface,
  writes,
  onReopened,
}: {
  surface: CommentSurface;
  writes: CommentWrites;
  onReopened?: () => void;
}): (thread: CommentThread) => void {
  const { select } = useCommentViewActions();
  return (thread) => {
    writes.reopen(
      { threadId: thread.id },
      {
        onError: (error) => {
          notifyFailure(error, "UNEXPECTED");
        },
        onSuccess: () => {
          select(surface.key, thread.id);
          onReopened?.();
        },
      },
    );
  };
}
