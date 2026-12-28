import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import {
  NEW_COMMENT_FIELD,
  useCommentDraft,
  useCommentViewActions,
  useIsPointedComment,
  useRequestedThread,
  useSelectedThread,
  useSentThread,
} from "~/hooks/use-comment-view";
import type { AnchorCapture } from "~/lib/comment-anchor";
import {
  enterTask,
  keptThread,
  readerKeyOf,
  rememberPanel,
  rememberThread,
} from "~/lib/task-panels";

const CAPTURE: AnchorCapture = {
  anchor: { unit: "block", exact: "limit", prefix: "We ", suffix: " every" },
  placement: { block: 2, unit: 0, start: 3, end: 8 },
};

function keptTab(path: string): string {
  enterTask("kept");
  rememberPanel("kept", { tabs: [path], doc: path });
  return readerKeyOf({ taskId: "kept", path });
}

function view(key: string) {
  return renderHook(() => ({
    selected: useSelectedThread(key),
    draft: useCommentDraft(key),
    sent: useSentThread(key),
    actions: useCommentViewActions(),
  }));
}

it("selects a thread per document, and clears it", () => {
  const { result: plan } = renderHook(() => useSelectedThread("task\nplan.md"));
  const { result: notes } = renderHook(() =>
    useSelectedThread("task\nnotes.md"),
  );
  const { result: actions } = renderHook(() => useCommentViewActions());

  act(() => {
    actions.current.select("task\nplan.md", "t1");
  });

  expect(plan.current).toBe("t1");
  expect(notes.current).toBeNull();

  act(() => {
    actions.current.select("task\nplan.md", null);
  });

  expect(plan.current).toBeNull();
});

it("keeps a field's text per document until it is emptied", () => {
  const { result } = renderHook(() => useCommentViewActions());

  result.current.keepText({
    key: "task\nplan.md",
    field: "reply:t1",
    text: "Hm",
  });

  expect(result.current.textOf("task\nplan.md", "reply:t1")).toBe("Hm");
  expect(result.current.textOf("task\nnotes.md", "reply:t1")).toBe("");
  expect(result.current.textOf("task\nplan.md", "reply:t2")).toBe("");

  result.current.keepText({
    key: "task\nplan.md",
    field: "reply:t1",
    text: "",
  });

  expect(result.current.textOf("task\nplan.md", "reply:t1")).toBe("");
});

it("re-renders no reader of the selection while text is kept", () => {
  let reads = 0;
  renderHook(() => {
    reads += 1;
    return useSelectedThread("task\nplan.md");
  });
  const { result } = renderHook(() => useCommentViewActions());
  const counted = reads;

  result.current.keepText({
    key: "task\nplan.md",
    field: "reply:t1",
    text: "a",
  });

  expect(reads).toBe(counted);
});

it("opens a draft that clears the selected thread, and a selection that clears the draft", () => {
  const { result } = view("task\ndraft.md");

  act(() => {
    result.current.actions.select("task\ndraft.md", "t1");
  });
  act(() => {
    result.current.actions.compose("task\ndraft.md", CAPTURE);
  });

  expect(result.current.selected).toBeNull();
  expect(result.current.draft).toBe(CAPTURE);

  result.current.actions.keepText({
    key: "task\ndraft.md",
    field: NEW_COMMENT_FIELD,
    text: "Draft",
  });
  act(() => {
    result.current.actions.select("task\ndraft.md", "t2");
  });

  expect(result.current.draft).toBeNull();
  expect(result.current.selected).toBe("t2");
  expect(
    result.current.actions.textOf("task\ndraft.md", NEW_COMMENT_FIELD),
  ).toBe("");
});

it("cancels a draft with its text", () => {
  const { result } = view("task\ncancel.md");
  act(() => {
    result.current.actions.compose("task\ncancel.md", CAPTURE);
  });
  result.current.actions.keepText({
    key: "task\ncancel.md",
    field: NEW_COMMENT_FIELD,
    text: "Draft",
  });

  act(() => {
    result.current.actions.cancel("task\ncancel.md");
  });

  expect(result.current.draft).toBeNull();
  expect(
    result.current.actions.textOf("task\ncancel.md", NEW_COMMENT_FIELD),
  ).toBe("");
});

it("sends a draft with its own anchor, selects the thread it became, and keeps the draft's placement for it", () => {
  const { result } = view("task\nsent.md");
  act(() => {
    result.current.actions.compose("task\nsent.md", CAPTURE);
  });
  const sent: AnchorCapture[] = [];

  act(() => {
    result.current.actions.submitDraft("task\nsent.md", (capture) => {
      sent.push(capture);
      return "t9";
    });
  });

  expect(sent).toEqual([CAPTURE]);
  expect(result.current.draft).toBeNull();
  expect(result.current.selected).toBe("t9");
  expect(result.current.sent).toEqual({
    threadId: "t9",
    placement: CAPTURE.placement,
  });

  act(() => {
    result.current.actions.submitDraft("task\nsent.md", () => "t10");
  });

  expect(result.current.selected).toBe("t9");
  expect(result.current.sent?.threadId).toBe("t9");
});

it("forgets a sent thread's placement once the worker placed it", () => {
  const { result } = view("task\nplaced.md");
  act(() => {
    result.current.actions.compose("task\nplaced.md", CAPTURE);
  });
  act(() => {
    result.current.actions.submitDraft("task\nplaced.md", () => "t9");
  });

  act(() => {
    result.current.actions.placed("task\nplaced.md", "t8");
  });

  expect(result.current.sent?.threadId).toBe("t9");

  act(() => {
    result.current.actions.placed("task\nplaced.md", "t9");
  });

  expect(result.current.sent).toBeNull();
});

it("reopens a refused draft with its text when the document shows nothing else", () => {
  const key = "task\nrefused.md";
  const { result } = view(key);
  act(() => {
    result.current.actions.compose(key, CAPTURE);
  });
  act(() => {
    result.current.actions.submitDraft(key, () => "t9");
  });

  act(() => {
    result.current.actions.refused({
      key,
      threadId: "t9",
      capture: CAPTURE,
      body: "Too short?",
    });
  });

  expect(result.current.sent).toBeNull();
  expect(result.current.selected).toBeNull();
  expect(result.current.draft).toBe(CAPTURE);
  expect(result.current.actions.textOf(key, NEW_COMMENT_FIELD)).toBe(
    "Too short?",
  );
});

it("keeps a refused draft's text without reopening it over another selected thread", () => {
  const key = "task\nrefused-selected.md";
  const { result } = view(key);
  act(() => {
    result.current.actions.compose(key, CAPTURE);
  });
  act(() => {
    result.current.actions.submitDraft(key, () => "t9");
  });
  act(() => {
    result.current.actions.select(key, "t1");
  });

  act(() => {
    result.current.actions.refused({
      key,
      threadId: "t9",
      capture: CAPTURE,
      body: "Too short?",
    });
  });

  expect(result.current.selected).toBe("t1");
  expect(result.current.draft).toBeNull();
  expect(result.current.actions.textOf(key, NEW_COMMENT_FIELD)).toBe(
    "Too short?",
  );
});

it("leaves another open draft and its text alone when a sent draft is refused", () => {
  const key = "task\nrefused-drafting.md";
  const other: AnchorCapture = {
    ...CAPTURE,
    placement: { ...CAPTURE.placement, block: 5 },
  };
  const { result } = view(key);
  act(() => {
    result.current.actions.compose(key, CAPTURE);
  });
  act(() => {
    result.current.actions.submitDraft(key, () => "t9");
  });
  act(() => {
    result.current.actions.compose(key, other);
  });
  result.current.actions.keepText({
    key,
    field: NEW_COMMENT_FIELD,
    text: "Typing",
  });

  act(() => {
    result.current.actions.refused({
      key,
      threadId: "t9",
      capture: CAPTURE,
      body: "Too short?",
    });
  });

  expect(result.current.draft).toBe(other);
  expect(result.current.actions.textOf(key, NEW_COMMENT_FIELD)).toBe("Typing");
});

it("selects a requested thread once the document shows it, then forgets the request", () => {
  const request = {
    taskId: "task",
    path: "plan.md",
    threadId: "t1",
    commentId: "c4",
  };
  const { result } = renderHook(() => ({
    requested: useRequestedThread("task", "plan.md"),
    selected: useSelectedThread("doc-1"),
    pointed: useIsPointedComment("doc-1", "c4"),
    actions: useCommentViewActions(),
  }));

  act(() => {
    result.current.actions.request(request);
  });
  expect(result.current.requested).toBe("t1");

  act(() => {
    result.current.actions.reveal(request, { key: "doc-1", threadIds: [] });
  });
  expect(result.current.selected).toBeNull();
  expect(result.current.requested).toBe("t1");

  act(() => {
    result.current.actions.reveal(request, {
      key: "doc-1",
      threadIds: ["t0", "t1"],
    });
  });
  expect(result.current.selected).toBe("t1");
  expect(result.current.requested).toBeNull();
  expect(result.current.pointed).toBe(true);

  act(() => {
    result.current.actions.pointedOut("doc-1");
  });
  expect(result.current.pointed).toBe(false);
});

it("leaves the document unselected when the requested thread was deleted", () => {
  const request = {
    taskId: "task",
    path: "gone.md",
    threadId: "deleted",
    commentId: null,
  };
  const { result } = renderHook(() => ({
    selected: useSelectedThread("doc-2"),
    actions: useCommentViewActions(),
  }));

  act(() => {
    result.current.actions.request(request);
    result.current.actions.reveal(request, { key: "doc-2", threadIds: ["t9"] });
  });

  expect(result.current.selected).toBeNull();
});

it("copies the thread a document opens or closes into its task's memory", () => {
  const key = keptTab("copied.md");
  const { result } = view(key);

  act(() => {
    result.current.actions.select(key, "t1");
  });
  expect(keptThread(key)).toBe("t1");

  act(() => {
    result.current.actions.compose(key, CAPTURE);
  });
  expect(keptThread(key)).toBeNull();
});

it("opens again the thread a document's task remembers, once, when the document is read again", () => {
  const key = keptTab("recalled.md");
  rememberThread(key, "t9");
  const { result } = view(key);

  act(() => {
    result.current.actions.recall(key);
  });
  expect(result.current.selected).toBe("t9");

  act(() => {
    result.current.actions.select(key, null);
    result.current.actions.recall(key);
  });
  expect(result.current.selected).toBeNull();
});
