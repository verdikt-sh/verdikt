import type { CommentThread } from "@repo/sdk";
import { RotateCcw } from "lucide-react";

import { MemberAvatar } from "~/components/member-avatar";
import { Button } from "~/components/ui/button";
import { CommentAuthor } from "~/features/comments/components/comment-author";
import { CommentBody } from "~/features/comments/components/comment-body";
import { formatAge } from "~/lib/age";

type ResolvedRowProps = {
  thread: CommentThread;
  now: Date;
  onReopen: () => void;
};

export function ResolvedRow({ thread, now, onReopen }: ResolvedRowProps) {
  const first = thread.comments[0];
  return (
    <div
      role="listitem"
      className="flex items-start gap-2 rounded-md px-2 py-1.5"
    >
      <span className="mt-0.5 flex">
        <MemberAvatar name={first?.author.name ?? "Someone"} size="sm" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-1.5">
          <CommentAuthor
            comment={first}
            className="text-row-muted font-medium"
          />
          <span className="shrink-0 text-detail-muted tabular-nums">
            {formatAge(new Date(thread.createdAt), now)}
          </span>
        </span>
        <span className="mt-0.5 block truncate border-l-2 pl-1.5 text-note-muted">
          {thread.anchor.exact}
        </span>
        <span className="mt-0.5 line-clamp-1 text-row-muted wrap-anywhere">
          {first === undefined ? null : <CommentBody body={first.body} />}
        </span>
      </span>
      <Button
        variant="ghost-muted"
        size="xs"
        className="shrink-0"
        aria-label={`Reopen the thread on "${thread.anchor.exact}"`}
        onClick={onReopen}
      >
        <RotateCcw aria-hidden="true" />
        Reopen
      </Button>
    </div>
  );
}
