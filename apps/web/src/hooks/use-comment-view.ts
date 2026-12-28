import type { Placement } from "@repo/passage/resolve";
import { create } from "zustand";

import type { AnchorCapture } from "~/lib/comment-anchor";
import { keptThread, rememberThread } from "~/lib/task-panels";

type KeptText = { key: string; field: string; text: string };

export type SentThread = { threadId: string; placement: Placement };

type Refusal = {
  key: string;
  threadId: string;
  capture: AnchorCapture;
  body: string;
};

type RequestedThread = { threadId: string; commentId: string | null };

type ThreadRequest = RequestedThread & { taskId: string; path: string };

type CommentViewActions = {
  select: (key: string, threadId: string | null) => void;
  request: (request: ThreadRequest) => void;
  reveal: (
    request: Omit<ThreadRequest, "commentId">,
    shown: { key: string; threadIds: readonly string[] },
  ) => void;
  pointedOut: (key: string) => void;
  recall: (key: string) => void;
  compose: (key: string, capture: AnchorCapture) => void;
  cancel: (key: string) => void;
  submitDraft: (key: string, send: (capture: AnchorCapture) => string) => void;
  placed: (key: string, threadId: string) => void;
  refused: (refusal: Refusal) => void;
  keepText: (kept: KeptText) => void;
  textOf: (key: string, field: string) => string;
};

type CommentViewState = {
  selected: ReadonlyMap<string, string>;
  drafts: ReadonlyMap<string, AnchorCapture>;
  sentThreads: ReadonlyMap<string, SentThread>;
  requested: ReadonlyMap<string, RequestedThread>;
  pointed: ReadonlyMap<string, string>;
  actions: CommentViewActions;
};

export const NEW_COMMENT_FIELD = "new";

const useCommentViewStore = create<CommentViewState>()((set, get) => {
  const texts = new Map<string, string>();
  const keepText = ({ key, field, text }: KeptText) => {
    if (text === "") texts.delete(`${key}\n${field}`);
    else texts.set(`${key}\n${field}`, text);
  };
  const textOf = (key: string, field: string) =>
    texts.get(`${key}\n${field}`) ?? "";
  const forgetSent = (key: string, threadId: string) => {
    const { sentThreads } = get();
    return sentThreads.get(key)?.threadId === threadId
      ? changed(sentThreads, { key, value: null })
      : sentThreads;
  };
  return {
    selected: new Map(),
    drafts: new Map(),
    sentThreads: new Map(),
    requested: new Map(),
    pointed: new Map(),
    actions: {
      request: (request) => {
        set({
          requested: changed(get().requested, {
            key: documentOf(request),
            value: {
              threadId: request.threadId,
              commentId: request.commentId,
            },
          }),
        });
      },
      reveal: (request, { key, threadIds }) => {
        const wanted = get().requested.get(documentOf(request));
        if (wanted?.threadId !== request.threadId) return;
        if (!threadIds.includes(request.threadId)) return;
        set({
          requested: changed(get().requested, {
            key: documentOf(request),
            value: null,
          }),
        });
        get().actions.select(key, request.threadId);
        set({
          pointed: changed(get().pointed, { key, value: wanted.commentId }),
        });
      },
      pointedOut: (key) => {
        set({ pointed: changed(get().pointed, { key, value: null }) });
      },
      select: (key, threadId) => {
        keepText({ key, field: NEW_COMMENT_FIELD, text: "" });
        set({
          selected: changed(get().selected, { key, value: threadId }),
          drafts: changed(get().drafts, { key, value: null }),
        });
      },
      recall: (key) => {
        const { selected, drafts } = get();
        const threadId = keptThread(key);
        if (threadId === null || selected.has(key) || drafts.has(key)) return;
        set({ selected: changed(selected, { key, value: threadId }) });
      },
      compose: (key, capture) => {
        set({
          selected: changed(get().selected, { key, value: null }),
          drafts: changed(get().drafts, { key, value: capture }),
        });
      },
      cancel: (key) => {
        keepText({ key, field: NEW_COMMENT_FIELD, text: "" });
        set({ drafts: changed(get().drafts, { key, value: null }) });
      },
      submitDraft: (key, send) => {
        const draft = get().drafts.get(key);
        if (draft === undefined) return;
        const threadId = send(draft);
        keepText({ key, field: NEW_COMMENT_FIELD, text: "" });
        set({
          selected: changed(get().selected, { key, value: threadId }),
          drafts: changed(get().drafts, { key, value: null }),
          sentThreads: changed(get().sentThreads, {
            key,
            value: { threadId, placement: draft.placement },
          }),
        });
      },
      placed: (key, threadId) => {
        set({ sentThreads: forgetSent(key, threadId) });
      },
      refused: ({ key, threadId, capture, body }) => {
        const { selected, drafts } = get();
        const shown = selected.get(key);
        const free =
          !drafts.has(key) && (shown === undefined || shown === threadId);
        if (!drafts.has(key)) {
          keepText({ key, field: NEW_COMMENT_FIELD, text: body });
        }
        set({
          sentThreads: forgetSent(key, threadId),
          ...(free && {
            selected: changed(selected, { key, value: null }),
            drafts: changed(drafts, { key, value: capture }),
          }),
        });
      },
      keepText,
      textOf,
    },
  };
});

function documentOf({ taskId, path }: { taskId: string; path: string }) {
  return `${taskId}\n${path}`;
}

useCommentViewStore.subscribe((state, previous) => {
  if (state.selected === previous.selected) return;
  const keys = new Set([...state.selected.keys(), ...previous.selected.keys()]);
  for (const key of keys) {
    const threadId = state.selected.get(key) ?? null;
    if (threadId !== (previous.selected.get(key) ?? null)) {
      rememberThread(key, threadId);
    }
  }
});

function changed<T>(
  map: ReadonlyMap<string, T>,
  { key, value }: { key: string; value: T | null },
): ReadonlyMap<string, T> {
  if (value === null && !map.has(key)) return map;
  const next = new Map(map);
  if (value === null) next.delete(key);
  else next.set(key, value);
  return next;
}

export function useSelectedThread(key: string): string | null {
  return useCommentViewStore((state) => state.selected.get(key) ?? null);
}

export function useCommentDraft(key: string): AnchorCapture | null {
  return useCommentViewStore((state) => state.drafts.get(key) ?? null);
}

export function useSentThread(key: string): SentThread | null {
  return useCommentViewStore((state) => state.sentThreads.get(key) ?? null);
}

export function useRequestedThread(
  taskId: string,
  path: string,
): string | null {
  return useCommentViewStore(
    (state) =>
      state.requested.get(documentOf({ taskId, path }))?.threadId ?? null,
  );
}

export function useIsPointedComment(key: string, commentId: string): boolean {
  return useCommentViewStore((state) => state.pointed.get(key) === commentId);
}

export function useCommentViewActions(): CommentViewActions {
  return useCommentViewStore((state) => state.actions);
}
