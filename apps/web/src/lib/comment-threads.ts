import type { Comment, CommentThread, CommentThreadList } from "@repo/sdk";

import type { AnchoredThread } from "~/lib/comment-anchor";

export type Reply = { threadId: string; comment: Comment };

export type RemovedComment = { threadId: string; commentId: string };

export type EditedComment = RemovedComment & { body: string; at: string };

export type ResolvedThread = { threadId: string; at: string | null };

type Reverted = { before: CommentThreadList; threadId: string };

function openThreads(list: CommentThreadList): readonly CommentThread[] {
  return list.threads.filter((thread) => thread.resolvedAt === null);
}

function startedBy(
  threads: readonly CommentThread[],
  mine: string | null,
): readonly CommentThread[] {
  if (mine === null) return threads;
  return threads.flatMap((thread) =>
    thread.comments[0]?.author.id === mine
      ? [
          {
            ...thread,
            comments: thread.comments.filter(
              (comment) => comment.author.id === mine,
            ),
          },
        ]
      : [],
  );
}

export function visibleThreads(
  list: CommentThreadList,
  mine: string | null,
): readonly CommentThread[] {
  return startedBy(openThreads(list), mine);
}

export function resolvedThreads(
  list: CommentThreadList,
  mine: string | null,
): readonly CommentThread[] {
  return startedBy(
    list.threads.filter((thread) => thread.resolvedAt !== null),
    mine,
  );
}

export function outdatedThreads({
  threads,
  placed,
}: {
  threads: readonly CommentThread[];
  placed: ReadonlyMap<string, AnchoredThread | null>;
}): readonly CommentThread[] {
  return threads.filter((thread) => placed.get(thread.id) === null);
}

export function threadsOfUnit({
  threads,
  placed,
  selected,
}: {
  threads: readonly CommentThread[];
  placed: ReadonlyMap<string, AnchoredThread | null>;
  selected: string;
}): readonly CommentThread[] {
  const chosen = placed.get(selected)?.placement ?? null;
  if (chosen === null) return [];
  return threads.filter((thread) => {
    const placement = placed.get(thread.id)?.placement ?? null;
    return (
      placement !== null &&
      placement.block === chosen.block &&
      placement.unit === chosen.unit
    );
  });
}

export function threadsOfLine({
  threads,
  placed,
  selected,
}: {
  threads: readonly CommentThread[];
  placed: ReadonlyMap<string, AnchoredThread | null>;
  selected: string;
}): readonly CommentThread[] {
  const line = placed.get(selected)?.source.line ?? null;
  if (line === null) return [];
  return threads.filter(
    (thread) => placed.get(thread.id)?.source.line === line,
  );
}

export function threadsOfPassage({
  inSource,
  ...passage
}: {
  inSource: boolean;
  threads: readonly CommentThread[];
  placed: ReadonlyMap<string, AnchoredThread | null>;
  selected: string;
}): readonly CommentThread[] {
  return inSource ? threadsOfLine(passage) : threadsOfUnit(passage);
}

export function neighbourOf(
  shown: readonly CommentThread[],
  threadId: string,
): string | null {
  const index = shown.findIndex(({ id }) => id === threadId);
  if (index === -1) return null;
  return (shown[index + 1] ?? shown[index - 1])?.id ?? null;
}

export function withReply(
  list: CommentThreadList,
  { threadId, comment }: Reply,
): CommentThreadList {
  return {
    threads: list.threads.map((thread) =>
      thread.id === threadId
        ? { ...thread, comments: [...thread.comments, comment] }
        : thread,
    ),
  };
}

export function withoutComment(
  list: CommentThreadList,
  { threadId, commentId }: RemovedComment,
): CommentThreadList {
  return {
    threads: list.threads.map((thread) =>
      thread.id === threadId
        ? {
            ...thread,
            comments: thread.comments.filter(
              (comment) => comment.id !== commentId,
            ),
          }
        : thread,
    ),
  };
}

export function withThread(
  list: CommentThreadList,
  thread: CommentThread,
): CommentThreadList {
  return {
    threads: [
      ...list.threads.filter((known) => known.id !== thread.id),
      thread,
    ],
  };
}

export function withoutThread(
  list: CommentThreadList,
  threadId: string,
): CommentThreadList {
  return { threads: list.threads.filter((thread) => thread.id !== threadId) };
}

function shownOf(comments: readonly Comment[]): Comment[] {
  return comments.filter(
    (comment, index) =>
      !comment.deleted ||
      comments.slice(index + 1).some((later) => !later.deleted),
  );
}

export function withEdit(
  list: CommentThreadList,
  { threadId, commentId, body, at }: EditedComment,
): CommentThreadList {
  return {
    threads: list.threads.map((thread) =>
      thread.id === threadId
        ? {
            ...thread,
            comments: thread.comments.map((comment) =>
              comment.id === commentId
                ? {
                    ...comment,
                    body,
                    writtenWith:
                      body === comment.body ? comment.writtenWith : null,
                    editedAt: at,
                  }
                : comment,
            ),
          }
        : thread,
    ),
  };
}

export function isLastCommentLeft(
  thread: CommentThread,
  commentId: string,
): boolean {
  return thread.comments.every(
    (comment) => comment.id === commentId || comment.deleted,
  );
}

export function withDeleted(
  list: CommentThreadList,
  { threadId, commentId }: RemovedComment,
): CommentThreadList {
  return {
    threads: list.threads.flatMap((thread) => {
      if (thread.id !== threadId) return [thread];
      if (isLastCommentLeft(thread, commentId)) return [];
      const comments = shownOf(
        thread.comments.map((comment) =>
          comment.id === commentId ? { ...comment, deleted: true } : comment,
        ),
      );
      return [{ ...thread, comments }];
    }),
  };
}

export function withResolved(
  list: CommentThreadList,
  { threadId, at }: ResolvedThread,
): CommentThreadList {
  return {
    threads: list.threads.map((thread) =>
      thread.id === threadId ? { ...thread, resolvedAt: at } : thread,
    ),
  };
}

function threadIn(
  list: CommentThreadList,
  threadId: string,
): CommentThread | undefined {
  return list.threads.find((thread) => thread.id === threadId);
}

function withThreadChanged(
  list: CommentThreadList,
  {
    threadId,
    change,
  }: { threadId: string; change: (thread: CommentThread) => CommentThread },
): CommentThreadList {
  return {
    threads: list.threads.map((thread) =>
      thread.id === threadId ? change(thread) : thread,
    ),
  };
}

export function withEditReverted(
  list: CommentThreadList,
  { before, threadId, commentId }: Reverted & { commentId: string },
): CommentThreadList {
  const old = threadIn(before, threadId)?.comments.find(
    (comment) => comment.id === commentId,
  );
  if (old === undefined) return list;
  return withThreadChanged(list, {
    threadId,
    change: (thread) => ({
      ...thread,
      comments: thread.comments.map((comment) =>
        comment.id === commentId
          ? {
              ...comment,
              body: old.body,
              writtenWith: old.writtenWith,
              editedAt: old.editedAt,
            }
          : comment,
      ),
    }),
  });
}

export function withDeleteReverted(
  list: CommentThreadList,
  { before, threadId, commentId }: Reverted & { commentId: string },
): CommentThreadList {
  const index = before.threads.findIndex((thread) => thread.id === threadId);
  const old = before.threads[index];
  if (old === undefined) return list;
  if (threadIn(list, threadId) === undefined) {
    return { threads: list.threads.toSpliced(index, 0, old) };
  }
  return withThreadChanged(list, {
    threadId,
    change: (thread) => {
      const current = new Map(
        thread.comments.map((comment) => [comment.id, comment]),
      );
      const known = new Set(old.comments.map((comment) => comment.id));
      const restored = old.comments.flatMap((comment) => {
        const now = current.get(comment.id);
        if (comment.id === commentId) {
          return [{ ...(now ?? comment), deleted: comment.deleted }];
        }
        if (now !== undefined) return [now];
        return comment.deleted ? [comment] : [];
      });
      return {
        ...thread,
        comments: [
          ...restored,
          ...thread.comments.filter((comment) => !known.has(comment.id)),
        ],
      };
    },
  });
}

export function withResolutionReverted(
  list: CommentThreadList,
  { before, threadId }: Reverted,
): CommentThreadList {
  const old = threadIn(before, threadId);
  if (old === undefined) return list;
  return withResolved(list, { threadId, at: old.resolvedAt });
}
