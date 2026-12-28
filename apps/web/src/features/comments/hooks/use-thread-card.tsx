import type { CommentAuthor, CommentThread } from "@repo/sdk";
import { useEffect, useRef, useState } from "react";

import { useCommentReads } from "~/api/comment-reads.mutations";
import type { useCommentWrites } from "~/api/comment.mutations";
import {
  useCommentAuthor,
  useCommentThreads,
  useUnreadThread,
} from "~/api/comment.queries";
import type { CommentSurface } from "~/components/app-shell/comment-surface";
import { NotSentMark } from "~/components/app-shell/not-sent-mark";
import { CopyForAgentAction } from "~/features/comments/components/thread/copy-for-agent-action";
import { ThreadCard } from "~/features/comments/components/thread/thread-card";
import { copyForAgent } from "~/features/comments/lib/copy-for-agent";
import {
  useCommentViewActions,
  useSelectedThread,
} from "~/hooks/use-comment-view";
import { useNow } from "~/hooks/use-now";
import { neighbourOf, threadsOfPassage } from "~/lib/comment-threads";
import {
  notifyDismissible,
  notifySaveRefused,
  notifyUndoable,
  notifyFailure,
} from "~/lib/notify";

export type CommentWrites = ReturnType<typeof useCommentWrites>;

type ShownThread = {
  thread: CommentThread;
  outdated: boolean;
  raised?: boolean;
};

type NewLine = { threadId: string | null; from: string | null };

function useOpenedThreadRead(
  selected: string | null,
  { taskId, threads }: { taskId: string; threads: readonly CommentThread[] },
) {
  const { markRead, markUnread } = useCommentReads();
  const firstUnread = useUnreadThread(selected ?? "")?.firstUnreadId ?? null;
  const [line, setLine] = useState<NewLine>({
    threadId: selected,
    from: firstUnread,
  });
  if (line.threadId !== selected) {
    setLine({ threadId: selected, from: firstUnread });
  }
  const upTo =
    threads.find((thread) => thread.id === selected)?.comments.at(-1)?.id ??
    null;
  const read = useRef<string | null>(null);
  useEffect(() => {
    if (selected === null || upTo === null) {
      read.current = null;
      return;
    }
    const key = `${selected}\n${upTo}`;
    if (read.current === key) return;
    read.current = key;
    markRead({ taskId, threadId: selected, upTo });
  }, [taskId, selected, upTo, markRead]);
  const newFrom = (threadId: string): string | null =>
    line.threadId === threadId ? line.from : null;
  const unreadFrom = (threadId: string, commentId: string): void => {
    setLine({ threadId, from: commentId });
    markUnread({ threadId, commentId });
  };
  return { newFrom, unreadFrom };
}

function refuse(error: unknown): void {
  notifyFailure(error, "UNEXPECTED");
}

export function useThreadCard({
  surface,
  writes,
}: {
  surface: CommentSurface;
  writes: CommentWrites;
}): (shown: ShownThread) => React.ReactNode {
  const selected = useSelectedThread(surface.key);
  const { select } = useCommentViewActions();
  const author = useCommentAuthor();
  const now = useNow();
  const threads = useCommentThreads(surface.taskId, surface.path);
  const { newFrom, unreadFrom } = useOpenedThreadRead(selected, {
    taskId: surface.taskId,
    threads,
  });
  const nextAfter = (threadId: string): string | null => {
    if (surface.placed === null) return null;
    const shown = threadsOfPassage({
      inSource: surface.view === "source",
      threads,
      placed: surface.placed,
      selected: threadId,
    });
    return neighbourOf(shown, threadId);
  };
  const send = (reply: {
    threadId: string;
    body: string;
    author: CommentAuthor;
  }): void => {
    writes.reply(reply, {
      onError: (error) => {
        notifySaveRefused(error, () => {
          send(reply);
        });
      },
    });
  };
  const resolve = (thread: CommentThread): void => {
    const threadId = thread.id;
    if (selected === threadId) select(surface.key, nextAfter(threadId));
    const drop = notifyUndoable("COMMENT.RESOLVED", {
      detail: thread.anchor.exact,
      onUndo: () => {
        writes.reopen({ threadId }, { onError: refuse });
      },
    });
    writes.resolve(
      { threadId },
      {
        onError: (error) => {
          drop();
          refuse(error);
        },
      },
    );
  };
  return ({ thread, outdated, raised = false }: ShownThread) => (
    <ThreadCard
      key={thread.id}
      raised={raised}
      docKey={surface.key}
      thread={thread}
      expanded={thread.id === selected}
      outdated={outdated}
      now={now}
      me={author?.id ?? null}
      markOf={(commentId) => (
        <>
          <NotSentMark
            kind="comment"
            rowId={commentId}
            className="relative z-10"
          />
          {commentId === thread.comments[0]?.id && (
            <NotSentMark
              kind="thread"
              rowId={thread.id}
              className="relative z-10"
            />
          )}
        </>
      )}
      newFrom={newFrom(thread.id)}
      onMarkUnread={(commentId) => {
        unreadFrom(thread.id, commentId);
      }}
      onSelect={() => {
        select(surface.key, thread.id);
      }}
      actions={
        <CopyForAgentAction
          onCopy={() => {
            void copyForAgent({
              path: surface.path,
              threads: [thread],
              outdated: new Set(outdated ? [thread.id] : []),
            });
          }}
        />
      }
      onReply={
        author === null
          ? null
          : (body) => {
              send({ threadId: thread.id, body, author });
            }
      }
      onResolve={() => {
        resolve(thread);
      }}
      onEdit={({ commentId, body }) => {
        writes.edit(
          { threadId: thread.id, commentId, body },
          { onError: refuse },
        );
      }}
      onDelete={(commentId) => {
        const drop = notifyDismissible("COMMENT.DELETED");
        writes.remove(
          { threadId: thread.id, commentId },
          {
            onError: (error) => {
              drop();
              refuse(error);
            },
          },
        );
      }}
    />
  );
}
