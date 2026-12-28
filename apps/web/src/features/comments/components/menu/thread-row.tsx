import type { CommentThread } from "@repo/sdk";

import { MemberAvatar } from "~/components/member-avatar";
import { Button } from "~/components/ui/button";
import { UnreadDot } from "~/components/unread-dot";
import { CommentAuthor } from "~/features/comments/components/comment-author";
import { CommentBody } from "~/features/comments/components/comment-body";
import { MarkUnreadMenu } from "~/features/comments/components/thread/mark-unread-menu";
import { formatAge } from "~/lib/age";

type ThreadRowProps = {
  thread: CommentThread;
  outdated: boolean;
  selected: boolean;
  unread: boolean;
  markable: boolean;
  now: Date;
  onChoose: () => void;
  onMarkUnread: () => void;
};

function repliesOf(count: number): string {
  return `${count} ${count === 1 ? "reply" : "replies"}`;
}

export function ThreadRow({
  thread,
  outdated,
  selected,
  unread,
  markable,
  now,
  onChoose,
  onMarkUnread,
}: ThreadRowProps) {
  const first = thread.comments[0];
  const replies = thread.comments.length - 1;
  return (
    <div role="listitem">
      <MarkUnreadMenu mine={!markable} onMarkUnread={onMarkUnread}>
        <Button
          variant="file-row"
          size="cover"
          className="w-full justify-start text-left whitespace-normal"
          data-open={selected || undefined}
          aria-current={selected || undefined}
          data-unread={unread || undefined}
          onClick={onChoose}
        >
          <span className="flex min-w-0 flex-1 items-start gap-2 px-2 py-1.5">
            <span className="mt-0.5 flex">
              <MemberAvatar name={first?.author.name ?? "Someone"} size="sm" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-1.5">
                {unread && (
                  <UnreadDot
                    role="img"
                    aria-label="Unread comments"
                    className="self-center"
                  />
                )}
                <CommentAuthor
                  comment={first}
                  className={`text-row ${unread ? "font-semibold" : "font-medium"}`}
                />
                <span className="shrink-0 text-detail-muted tabular-nums">
                  {formatAge(new Date(thread.createdAt), now)}
                </span>
                {replies > 0 ? (
                  <span className="ml-auto shrink-0 text-detail-muted tabular-nums">
                    {repliesOf(replies)}
                  </span>
                ) : null}
              </span>
              <span
                className={`mt-0.5 block truncate border-l-2 pl-1.5 text-note-muted ${outdated ? "border-border line-through decoration-muted-foreground/60" : "border-(--comment-highlight-active)"}`}
              >
                {thread.anchor.exact}
              </span>
              <span className="mt-0.5 line-clamp-2 text-row wrap-anywhere">
                {first === undefined ? null : <CommentBody body={first.body} />}
              </span>
            </span>
          </span>
        </Button>
      </MarkUnreadMenu>
    </div>
  );
}
