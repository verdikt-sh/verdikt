import type { Comment, CommentThread } from "@repo/sdk";
import { authorLine } from "@repo/sdk/author-line";
import { Check } from "lucide-react";
import { Fragment, useRef, useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { MemberAvatar } from "~/components/member-avatar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { CommentField } from "~/features/comments/components/thread/comment-field";
import { CommentRow } from "~/features/comments/components/thread/comment-row";
import { MarkUnreadMenu } from "~/features/comments/components/thread/mark-unread-menu";
import { isLastCommentLeft } from "~/lib/comment-threads";

type EditedBody = { commentId: string; body: string };

type ThreadCardProps = {
  docKey: string;
  thread: CommentThread;
  expanded: boolean;
  outdated?: boolean;
  now: Date;
  me: string | null;
  onSelect: () => void;
  onReply: ((body: string) => void) | null;
  onResolve: () => void;
  onEdit: (edit: EditedBody) => void;
  onDelete: (commentId: string) => void;
  newFrom: string | null;
  onMarkUnread: (commentId: string) => void;
  actions?: React.ReactNode;
  raised?: boolean;
  markOf?: (commentId: string) => React.ReactNode;
};

type DeleteOffer = {
  thread: CommentThread;
  expanded: boolean;
  me: string | null;
};

type PendingDelete = {
  commentId: string;
  opener: HTMLElement | null;
  reader: HTMLElement | null;
};

type DeleteConfirmationProps = {
  pending: PendingDelete;
  lastLeft: boolean;
  replyField: React.RefObject<HTMLTextAreaElement | null>;
  onClose: () => void;
  onDelete: (commentId: string) => void;
};

function OutdatedQuote({ quote }: { quote: string }) {
  return (
    <div className="mb-2 px-0.5">
      <div className="mb-1.5 flex items-center gap-1.5">
        <Badge variant="caution">Outdated</Badge>
        <span className="text-detail-muted">The quoted text changed</span>
      </div>
      <p className="line-clamp-2 border-l-2 border-border pl-2 text-row-muted line-through decoration-muted-foreground/60">
        {quote}
      </p>
    </div>
  );
}

function keepReplyFieldOpen(event: React.MouseEvent): void {
  event.preventDefault();
}

function isMine(comment: Comment, me: string | null): boolean {
  return me !== null && comment.author.id === me;
}

function offersDelete(
  { thread, expanded, me }: DeleteOffer,
  commentId: string,
): boolean {
  return (
    expanded &&
    thread.comments.some(
      (comment) =>
        comment.id === commentId && !comment.deleted && isMine(comment, me),
    )
  );
}

function usePendingDelete(offer: DeleteOffer) {
  const card = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<PendingDelete | null>(null);
  if (pending !== null && !offersDelete(offer, pending.commentId)) {
    setPending(null);
  }
  const ask = (commentId: string, opener: HTMLElement | null): void => {
    const reader = card.current?.closest<HTMLElement>('[role="document"]');
    setPending({ commentId, opener, reader: reader ?? null });
  };
  const close = (): void => {
    setPending(null);
  };
  return { card, pending, ask, close };
}

function DeleteConfirmation({
  pending,
  lastLeft,
  replyField,
  onClose,
  onDelete,
}: DeleteConfirmationProps) {
  return (
    <ConfirmDialog
      title="Delete this comment?"
      description={
        lastLeft
          ? "It is the last comment of its thread, so the thread goes too."
          : "The rest of the thread stays."
      }
      confirmLabel="Delete"
      focus={{
        opener: pending.opener,
        moveOn: () => {
          const field = lastLeft ? null : replyField.current;
          (field?.isConnected === true ? field : pending.reader)?.focus();
        },
      }}
      onClose={onClose}
      onConfirm={() => {
        onDelete(pending.commentId);
      }}
    />
  );
}

function NewLine() {
  return (
    <div
      role="separator"
      aria-label="Unread comments"
      className="-mb-1 flex items-center gap-2 text-detail font-medium text-brand"
    >
      New
      <span aria-hidden="true" className="h-px flex-1 bg-brand/40" />
    </div>
  );
}

function repliesOf(count: number): string {
  return `${count} ${count === 1 ? "reply" : "replies"}`;
}

export function ThreadCard({
  docKey,
  thread,
  expanded,
  outdated = false,
  now,
  me,
  onSelect,
  onReply,
  onResolve,
  onEdit,
  onDelete,
  newFrom,
  onMarkUnread,
  actions,
  raised = false,
  markOf,
}: ThreadCardProps) {
  const first = thread.comments[0];
  const last = thread.comments.at(-1);
  const replies = thread.comments.length - 1;
  const shown = expanded ? thread.comments : thread.comments.slice(0, 1);
  const lift = expanded && raised ? "raised" : "flat";
  const replyField = useRef<HTMLTextAreaElement>(null);
  const { card, pending, ask, close } = usePendingDelete({
    thread,
    expanded,
    me,
  });
  return (
    <Card
      ref={card}
      size="sm"
      lift={lift}
      role="article"
      data-thread={thread.id}
      aria-label={`Comment thread on "${thread.anchor.exact}"`}
      aria-current={expanded || undefined}
      className={expanded ? "relative z-10" : "relative"}
    >
      <CardContent>
        {expanded ? null : (
          <Button
            variant="cover"
            size="cover"
            className="cursor-pointer"
            aria-label={`Open the thread by ${first === undefined ? "someone" : authorLine(first)}`}
            onClick={onSelect}
          />
        )}
        {outdated ? <OutdatedQuote quote={thread.anchor.exact} /> : null}
        <div className="flex flex-col gap-2.5">
          {shown.map((comment) => {
            const row = (
              <CommentRow
                docKey={docKey}
                comment={comment}
                expanded={expanded}
                now={now}
                mine={isMine(comment, me)}
                mark={markOf?.(comment.id)}
                onEdit={(body) => {
                  onEdit({ commentId: comment.id, body });
                }}
                onAskDelete={ask}
              />
            );
            if (!expanded || comment.deleted) {
              return <Fragment key={comment.id}>{row}</Fragment>;
            }
            return (
              <Fragment key={comment.id}>
                {comment.id === newFrom ? <NewLine /> : null}
                <MarkUnreadMenu
                  mine={isMine(comment, me)}
                  onMarkUnread={() => {
                    onMarkUnread(comment.id);
                  }}
                >
                  <div>{row}</div>
                </MarkUnreadMenu>
              </Fragment>
            );
          })}
        </div>
        {!expanded && replies > 0 && last !== undefined ? (
          <div className="mt-2 flex items-center gap-1.5 pl-7 text-row-muted">
            <MemberAvatar name={last.author.name} size="xs" />
            {repliesOf(replies)}
          </div>
        ) : null}
        {expanded && onReply !== null ? (
          <div className="mt-2.5">
            <CommentField
              ref={replyField}
              docKey={docKey}
              field={`reply:${thread.id}`}
              label="Reply"
              placeholder="Reply…"
              submit="Reply"
              onSubmit={onReply}
            />
          </div>
        ) : null}
        {expanded ? (
          <div className="mt-1.5 -mb-0.5 flex items-center">
            {actions}
            <Button
              variant="ghost-muted"
              size="xs"
              className="-mr-0.5 ml-auto"
              onMouseDown={keepReplyFieldOpen}
              onClick={onResolve}
            >
              <Check aria-hidden="true" />
              Resolve
            </Button>
          </div>
        ) : null}
        {pending === null ? null : (
          <DeleteConfirmation
            pending={pending}
            lastLeft={isLastCommentLeft(thread, pending.commentId)}
            replyField={replyField}
            onClose={close}
            onDelete={onDelete}
          />
        )}
      </CardContent>
    </Card>
  );
}
