import type { CommentThread } from "@repo/sdk";

import { CopyAllButton } from "~/features/comments/components/menu/copy-all-button";
import { MarkAllReadButton } from "~/features/comments/components/menu/mark-all-read-button";
import { ResolvedRow } from "~/features/comments/components/menu/resolved-row";
import { ThreadRow } from "~/features/comments/components/menu/thread-row";

type CommentsMenuProps = {
  open: readonly CommentThread[];
  outdated: readonly CommentThread[];
  resolved: readonly CommentThread[];
  selected: string | null;
  unread: ReadonlySet<string>;
  authorId: string | null;
  now: Date;
  onChoose: (thread: CommentThread) => void;
  onMarkUnread: (thread: CommentThread, commentId: string) => void;
  onMarkAllRead: () => void;
  onReopen: (thread: CommentThread) => void;
  onCopyAll: () => void;
};

type GroupProps = {
  title: string;
  count: number;
  detail?: string;
  children: React.ReactNode;
};

function firstNotMine(
  thread: CommentThread,
  authorId: string | null,
): string | null {
  return (
    thread.comments.find(
      (comment) => !comment.deleted && comment.author.id !== authorId,
    )?.id ?? null
  );
}

function Group({ title, count, detail, children }: GroupProps) {
  return (
    <>
      <div className="flex items-baseline gap-1.5 px-2 pt-3 pb-1 text-detail-muted">
        <span className="font-medium">{title}</span>
        <span className="tabular-nums">{count}</span>
        {detail === undefined ? null : <span>{detail}</span>}
      </div>
      <ul aria-label={`${title} comments`} className="flex flex-col gap-px">
        {children}
      </ul>
    </>
  );
}

export function CommentsMenu({
  open,
  outdated,
  resolved,
  selected,
  unread,
  authorId,
  now,
  onChoose,
  onMarkUnread,
  onMarkAllRead,
  onReopen,
  onCopyAll,
}: CommentsMenuProps) {
  const count = open.length + outdated.length;
  const row = (thread: CommentThread, stale: boolean) => {
    const from = firstNotMine(thread, authorId);
    return (
      <ThreadRow
        key={thread.id}
        thread={thread}
        outdated={stale}
        selected={thread.id === selected}
        unread={unread.has(thread.id)}
        markable={from !== null}
        now={now}
        onChoose={() => {
          onChoose(thread);
        }}
        onMarkUnread={() => {
          if (from !== null) onMarkUnread(thread, from);
        }}
      />
    );
  };
  return (
    <>
      <div className="flex h-10 shrink-0 items-center gap-1.5 border-b pr-1.5 pl-3">
        <span className="text-row font-medium">Comments</span>
        <span className="text-note-muted tabular-nums">{count}</span>
        <span className="ml-auto flex items-center gap-0.5">
          {unread.size > 0 ? (
            <MarkAllReadButton onMarkAllRead={onMarkAllRead} />
          ) : null}
          {count > 0 ? <CopyAllButton onCopyAll={onCopyAll} /> : null}
        </span>
      </div>
      {count === 0 && resolved.length === 0 ? (
        <p className="px-3 py-4 text-row-muted">
          No comments yet. Select a passage in the document, then Comment.
        </p>
      ) : (
        <div className="max-h-[min(72vh,600px)] overflow-y-auto p-1">
          <ul aria-label="Open comments" className="flex flex-col gap-px">
            {open.map((thread) => row(thread, false))}
          </ul>
          {outdated.length > 0 ? (
            <Group
              title="Outdated"
              count={outdated.length}
              detail="· the quoted text changed"
            >
              {outdated.map((thread) => row(thread, true))}
            </Group>
          ) : null}
          {resolved.length > 0 ? (
            <Group title="Resolved" count={resolved.length}>
              {resolved.map((thread) => (
                <ResolvedRow
                  key={thread.id}
                  thread={thread}
                  now={now}
                  onReopen={() => {
                    onReopen(thread);
                  }}
                />
              ))}
            </Group>
          ) : null}
        </div>
      )}
    </>
  );
}
