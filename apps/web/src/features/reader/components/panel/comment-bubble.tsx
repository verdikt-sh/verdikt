import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { Check, MessageSquarePlus } from "lucide-react";

import { useCommentWrites } from "~/api/comment.mutations";
import { useCommentAuthor } from "~/api/comment.queries";
import {
  SelectionBubble,
  SelectionBubbleAction,
  SelectionBubbleSeparator,
} from "~/components/ui/selection-bubble";
import type { useSelectionBubble } from "~/features/reader/hooks/use-selection-bubble";
import { useCommentViewActions } from "~/hooks/use-comment-view";
import { notify } from "~/lib/notify";

type CommentBubbleProps = {
  taskId: string;
  path: string;
  docKey: string;
  bubble: ReturnType<typeof useSelectionBubble>;
  hidden: boolean;
};

function refuse(error: unknown): void {
  notify(exceptionCodeOf(error) ?? "UNEXPECTED");
}

export function CommentBubble({
  taskId,
  path,
  docKey,
  bubble,
  hidden,
}: CommentBubbleProps) {
  const author = useCommentAuthor();
  const writes = useCommentWrites(taskId, path);
  const { compose } = useCommentViewActions();
  const done = () => {
    bubble.onCapture(null);
    document.getSelection()?.removeAllRanges();
  };
  return (
    <SelectionBubble anchor={hidden ? null : bubble.anchor}>
      <SelectionBubbleAction
        icon={MessageSquarePlus}
        onPress={() => {
          if (bubble.capture === null) return;
          compose(docKey, bubble.capture);
          done();
        }}
      >
        Comment
      </SelectionBubbleAction>
      {author === null ? null : (
        <>
          <SelectionBubbleSeparator />
          <SelectionBubbleAction
            icon={Check}
            onPress={() => {
              if (bubble.capture === null) return;
              writes.createResolved(
                { anchor: bubble.capture.anchor, body: "Looks good", author },
                { onError: refuse },
              );
              done();
            }}
          >
            Approve
          </SelectionBubbleAction>
        </>
      )}
    </SelectionBubble>
  );
}
