import type {
  Comment,
  CommentAnchor,
  CommentAuthor,
  CommentThread,
  CommentThreadList,
} from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import {
  type RemovedComment,
  type Reply,
  withDeleted,
  withDeleteReverted,
  withEdit,
  withEditReverted,
  withoutComment,
  withoutThread,
  withReply,
  withResolutionReverted,
  withResolved,
  withThread,
} from "~/lib/comment-threads";
import { orpc } from "~/lib/host";
import {
  commentThreadsQuery,
  openCommentCountsQuery,
} from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type Refused = { onError: (error: unknown) => void };

type Answered = Refused & { onSuccess?: () => void };

type CreateRefused = { onError: (error: unknown, threadId: string) => void };

type CommentDocument = { taskId: string; path: string };

type NewReply = {
  threadId: string;
  body: string;
  author: CommentAuthor;
};

type NewThread = {
  anchor: CommentAnchor;
  body: string;
  author: CommentAuthor;
};

type Created = {
  thread: CommentThread;
  comment: Comment;
  refused: CreateRefused;
};

type Approved = {
  thread: CommentThread;
  comment: Comment;
  refused: Refused;
};

type EditedBody = RemovedComment & { body: string };

type ThreadRef = { threadId: string };

type Carried<TInput> = TInput & { refused: Refused };

type CommentWrites = {
  create: (thread: NewThread, refused: CreateRefused) => string;
  createResolved: (thread: NewThread, refused: Refused) => void;
  reply: (reply: NewReply, refused: Refused) => void;
  edit: (edit: EditedBody, refused: Refused) => void;
  remove: (comment: RemovedComment, refused: Refused) => void;
  resolve: (thread: ThreadRef, refused: Refused) => void;
  reopen: (thread: ThreadRef, answered: Answered) => void;
};

type Write<TInput> = {
  call: (input: TInput) => Promise<unknown>;
  apply: (list: CommentThreadList, input: TInput) => CommentThreadList;
  revert: (
    list: CommentThreadList,
    context: { input: TInput; before: CommentThreadList },
  ) => CommentThreadList;
};

function threadWrite<TInput>({
  queryClient,
  document,
}: {
  queryClient: QueryClient;
  document: CommentDocument;
}) {
  const { queryKey } = commentThreadsQuery(document.taskId, document.path);
  return (write: Write<TInput>) => {
    const mutation = optimisticMutation(queryClient, {
      queryKey,
      mutationKey: queryKey,
      serialized: true,
      ...write,
    });
    return {
      ...mutation,
      onSettled: () => {
        mutation.onSettled();
        void queryClient.invalidateQueries({
          queryKey: openCommentCountsQuery(document.taskId).queryKey,
        });
      },
    };
  };
}

function resolutionOf(
  list: CommentThreadList,
  { input, before }: { input: ThreadRef; before: CommentThreadList },
): CommentThreadList {
  return withResolutionReverted(list, { before, threadId: input.threadId });
}

function refuse(error: unknown, { refused }: { refused: Refused }): void {
  refused.onError(error);
}

function stamp(): string {
  return new Date().toISOString();
}

function threadOf({
  document,
  anchor,
  comment,
}: {
  document: CommentDocument;
  anchor: CommentAnchor;
  comment: Comment;
}): CommentThread {
  return {
    id: createUuidV7(),
    ...document,
    anchor,
    createdAt: comment.createdAt,
    resolvedAt: null,
    comments: [],
  };
}

function commentOf({
  body,
  author,
}: {
  body: string;
  author: CommentAuthor;
}): Comment {
  return {
    id: createUuidV7(),
    author,
    body,
    createdAt: new Date().toISOString(),
    editedAt: null,
    deleted: false,
  };
}

export function useCommentWrites(taskId: string, path: string): CommentWrites {
  const queryClient = useQueryClient();
  const write = { queryClient, document: { taskId, path } };
  const { mutate: create } = useMutation({
    ...threadWrite<Created>(write)({
      call: ({ thread, comment }) =>
        orpc.comment.createThread.call({
          id: thread.id,
          taskId,
          path,
          anchor: thread.anchor,
          comment: { id: comment.id, body: comment.body },
        }),
      apply: (list, { thread, comment }) =>
        withThread(list, { ...thread, comments: [comment] }),
      revert: (list, { input }) => withoutThread(list, input.thread.id),
    }),
    onError: (error, { thread, refused }) => {
      refused.onError(error, thread.id);
    },
  });
  const { mutate: createResolved } = useMutation({
    ...threadWrite<Approved>(write)({
      call: async ({ thread, comment }) => {
        await orpc.comment.createThread.call({
          id: thread.id,
          taskId,
          path,
          anchor: thread.anchor,
          comment: { id: comment.id, body: comment.body },
        });
        await orpc.comment.resolve.call({ threadId: thread.id });
      },
      apply: (list, { thread, comment }) =>
        withThread(list, {
          ...thread,
          resolvedAt: thread.createdAt,
          comments: [comment],
        }),
      revert: (list, { input }) => withoutThread(list, input.thread.id),
    }),
    onError: refuse,
  });
  const { mutate: reply } = useMutation(
    threadWrite<Reply>(write)({
      call: ({ threadId, comment }) =>
        orpc.comment.reply.call({
          threadId,
          id: comment.id,
          body: comment.body,
        }),
      apply: withReply,
      revert: (list, { input }) =>
        withoutComment(list, {
          threadId: input.threadId,
          commentId: input.comment.id,
        }),
    }),
  );
  const { mutate: edit } = useMutation({
    ...threadWrite<Carried<EditedBody>>(write)({
      call: ({ threadId, commentId, body }) =>
        orpc.comment.edit.call({ threadId, commentId, body }),
      apply: (list, input) => withEdit(list, { ...input, at: stamp() }),
      revert: (list, { input, before }) =>
        withEditReverted(list, { before, ...input }),
    }),
    onError: refuse,
  });
  const { mutate: remove } = useMutation({
    ...threadWrite<Carried<RemovedComment>>(write)({
      call: ({ threadId, commentId }) =>
        orpc.comment.delete.call({ threadId, commentId }),
      apply: withDeleted,
      revert: (list, { input, before }) =>
        withDeleteReverted(list, { before, ...input }),
    }),
    onError: refuse,
  });
  const { mutate: resolve } = useMutation({
    ...threadWrite<Carried<ThreadRef>>(write)({
      call: ({ threadId }) => orpc.comment.resolve.call({ threadId }),
      apply: (list, { threadId }) =>
        withResolved(list, { threadId, at: stamp() }),
      revert: resolutionOf,
    }),
    onError: refuse,
  });
  const { mutate: reopen } = useMutation({
    ...threadWrite<ThreadRef & { refused: Answered }>(write)({
      call: ({ threadId }) => orpc.comment.reopen.call({ threadId }),
      apply: (list, { threadId }) => withResolved(list, { threadId, at: null }),
      revert: resolutionOf,
    }),
    onError: refuse,
    onSuccess: (_data, { refused }) => {
      refused.onSuccess?.();
    },
  });
  return {
    edit: ({ threadId, commentId, body }, refused) => {
      edit({ threadId, commentId, body, refused });
    },
    remove: ({ threadId, commentId }, refused) => {
      remove({ threadId, commentId, refused });
    },
    resolve: ({ threadId }, refused) => {
      resolve({ threadId, refused });
    },
    reopen: ({ threadId }, refused) => {
      reopen({ threadId, refused });
    },
    create: ({ anchor, body, author }, refused) => {
      const comment = commentOf({ body, author });
      const thread = threadOf({ document: write.document, anchor, comment });
      create({ thread, comment, refused });
      return thread.id;
    },
    createResolved: ({ anchor, body, author }, refused) => {
      const comment = commentOf({ body, author });
      const thread = threadOf({ document: write.document, anchor, comment });
      createResolved({ thread, comment, refused });
    },
    reply: ({ threadId, body, author }, refused) => {
      reply({ threadId, comment: commentOf({ body, author }) }, refused);
    },
  };
}
