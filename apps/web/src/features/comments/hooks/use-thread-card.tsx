import type { CommentAuthor, CommentThread } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";

import type { useCommentWrites } from "~/api/comment.mutations";
import { useCommentAuthor, useCommentThreads } from "~/api/comment.queries";
import type { CommentSurface } from "~/components/app-shell/comment-surface";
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
  notify,
  notifyDismissible,
  notifySaveRefused,
  notifyUndoable,
} from "~/lib/notify";

export type CommentWrites = ReturnType<typeof useCommentWrites>;

type ShownThread = {
  thread: CommentThread;
  outdated: boolean;
  raised?: boolean;
};

function refuse(error: unknown): void {
  notify(exceptionCodeOf(error) ?? "UNEXPECTED");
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
      onError: () => {
        notifySaveRefused(() => {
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
