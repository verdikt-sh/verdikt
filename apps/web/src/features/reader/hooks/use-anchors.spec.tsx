import type { Placement } from "@repo/passage/resolve";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useAnchors } from "~/features/reader/hooks/use-anchors";
import type { ReaderComments } from "~/features/reader/lib/anchor/reader-comments";
import { parseDocument } from "~/features/reader/lib/markdown/parse-document";
import type { ReaderView } from "~/features/reader/lib/reader-document";

const engine = vi.hoisted(() => ({
  anchors: vi.fn<() => Promise<readonly (Placement | null)[] | null>>(),
}));

vi.mock("~/features/reader/lib/engine/reader-engine", () => ({
  readerEngine: () => ({ anchors: engine.anchors }),
}));

const SOURCE = "# Plan\n\nThe window is short.\n";
const PARSED = parseDocument(SOURCE);
const PLACED: Placement = { block: 1, unit: 0, start: 4, end: 10 };

function commentsOf(): ReaderComments {
  return {
    threads: [
      {
        id: "window",
        anchor: { unit: "block", exact: "window", prefix: null, suffix: null },
      },
    ],
    selected: null,
    unread: new Set(),
    draft: null,
    sent: null,
    onSelect: () => undefined,
    onAnchored: () => undefined,
    onPlaced: () => undefined,
    onCapture: null,
    onHost: () => undefined,
    outdated: false,
    onEnd: () => undefined,
    selectedOutdated: false,
  };
}

function anchorsOf() {
  const comments = commentsOf();
  return renderHook(() =>
    useAnchors({
      fingerprint: "f1",
      parsed: PARSED,
      source: SOURCE,
      comments,
      view: "rendered",
    }),
  );
}

beforeEach(() => {
  engine.anchors.mockReset();
});

it("asks again when a request comes back without an answer", async () => {
  engine.anchors
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce([PLACED]);

  const { result } = anchorsOf();

  await waitFor(() => {
    expect(result.current.marks).toEqual([
      { id: "window", placement: PLACED, exact: "window" },
    ]);
  });
  expect(engine.anchors).toHaveBeenCalledTimes(3);
});

it("gives up after two resends", async () => {
  engine.anchors.mockResolvedValue(null);

  const { result } = anchorsOf();

  await waitFor(() => {
    expect(engine.anchors).toHaveBeenCalledTimes(3);
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(engine.anchors).toHaveBeenCalledTimes(3);
  expect(result.current).toEqual({ marks: [], sourceMarks: [] });
});

it("reports every thread as lost once it gives up, and places them again on the next fingerprint", async () => {
  engine.anchors.mockResolvedValue(null);
  const onAnchored = vi.fn<ReaderComments["onAnchored"]>();
  const comments = { ...commentsOf(), onAnchored };
  const { result, rerender } = renderHook(
    ({ fingerprint }: { fingerprint: string }) =>
      useAnchors({
        fingerprint,
        parsed: PARSED,
        source: SOURCE,
        comments,
        view: "rendered",
      }),
    { initialProps: { fingerprint: "f1" } },
  );

  await waitFor(() => {
    expect(onAnchored).toHaveBeenLastCalledWith(new Map([["window", null]]));
  });
  expect(engine.anchors).toHaveBeenCalledTimes(3);

  engine.anchors.mockResolvedValue([PLACED]);
  rerender({ fingerprint: "f2" });

  await waitFor(() => {
    expect(result.current.marks).toEqual([
      { id: "window", placement: PLACED, exact: "window" },
    ]);
  });
  expect(engine.anchors).toHaveBeenCalledTimes(4);
});

it("reports a just-sent thread as lost too once it gives up", async () => {
  engine.anchors.mockResolvedValue(null);
  const onAnchored = vi.fn<ReaderComments["onAnchored"]>();
  const comments: ReaderComments = {
    ...commentsOf(),
    threads: [threadOf("window", "window"), threadOf("short", "short")],
    sent: { threadId: "short", placement: PLACED },
    onAnchored,
  };
  renderHook(() =>
    useAnchors({
      fingerprint: "f1",
      parsed: PARSED,
      source: SOURCE,
      comments,
      view: "rendered",
    }),
  );

  await waitFor(() => {
    expect(onAnchored).toHaveBeenLastCalledWith(
      new Map([
        ["window", null],
        ["short", null],
      ]),
    );
  });
});

function threadOf(id: string, exact: string) {
  return {
    id,
    anchor: { unit: "block" as const, exact, prefix: null, suffix: null },
  };
}

it("gives each placed thread its source line, columns and quote, in the Source only", async () => {
  engine.anchors.mockResolvedValue([PLACED, null]);
  const comments = {
    ...commentsOf(),
    threads: [threadOf("window", "window"), threadOf("gone", "a lost quote")],
  };

  const { result, rerender } = renderHook(
    ({ view }: { view: ReaderView }) =>
      useAnchors({
        fingerprint: "f1",
        parsed: PARSED,
        source: SOURCE,
        comments,
        view,
      }),
    { initialProps: { view: "source" } },
  );

  await waitFor(() => {
    expect(result.current.sourceMarks).toEqual([
      { id: "window", line: 3, columns: [4, 10], exact: "window" },
    ]);
  });

  rerender({ view: "rendered" });

  expect(result.current.sourceMarks).toEqual([]);
  expect(result.current.marks.map(({ id }) => id)).toEqual(["window"]);
});

it("gives no source mark while the placements are for another fingerprint", async () => {
  engine.anchors.mockResolvedValueOnce([PLACED]);
  const comments = commentsOf();
  const { result, rerender } = renderHook(
    ({ fingerprint }: { fingerprint: string }) =>
      useAnchors({
        fingerprint,
        parsed: PARSED,
        source: SOURCE,
        comments,
        view: "source",
      }),
    { initialProps: { fingerprint: "f1" } },
  );
  await waitFor(() => {
    expect(result.current.sourceMarks).toHaveLength(1);
  });
  engine.anchors.mockReturnValue(new Promise(() => undefined));

  rerender({ fingerprint: "f2" });

  expect(result.current.sourceMarks).toEqual([]);
});

it("gives no source mark in the Source when there is no thread to place", async () => {
  engine.anchors.mockResolvedValue([]);
  const comments = { ...commentsOf(), threads: [] };

  const { result } = renderHook(() =>
    useAnchors({
      fingerprint: "f1",
      parsed: PARSED,
      source: SOURCE,
      comments,
      view: "source",
    }),
  );

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(result.current).toEqual({ marks: [], sourceMarks: [] });
});

it("gives no source mark in the Source while the document is not parsed", async () => {
  engine.anchors.mockResolvedValue([PLACED]);
  const comments = commentsOf();

  const { result } = renderHook(() =>
    useAnchors({
      fingerprint: "f1",
      parsed: null,
      source: SOURCE,
      comments,
      view: "source",
    }),
  );

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(engine.anchors).not.toHaveBeenCalled();
  expect(result.current).toEqual({ marks: [], sourceMarks: [] });
});

it("keeps the same source marks across a render whose inputs did not change", async () => {
  engine.anchors.mockResolvedValue([PLACED]);
  const comments = commentsOf();
  const { result, rerender } = renderHook(
    ({ tick }: { tick: number }) => {
      void tick;
      return useAnchors({
        fingerprint: "f1",
        parsed: PARSED,
        source: SOURCE,
        comments,
        view: "source",
      });
    },
    { initialProps: { tick: 0 } },
  );
  await waitFor(() => {
    expect(result.current.sourceMarks).toHaveLength(1);
  });
  const before = result.current.sourceMarks;

  rerender({ tick: 1 });

  expect(result.current.sourceMarks).toBe(before);
});
