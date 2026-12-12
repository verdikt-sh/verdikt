import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { MeasuredVirtualListHandle } from "~/components/virtual-list";
import { useAnchorRows } from "~/features/reader/hooks/use-anchor-rows";
import type { AnchorMark } from "~/features/reader/lib/anchor/paint";
import type { AnchorUnit } from "~/features/reader/lib/anchor/quote-anchor";
import type { AnchorCapture } from "~/lib/comment-anchor";

const MARK: AnchorMark = {
  id: "thread-1",
  placement: { block: 0, unit: 0, start: 3, end: 8 },
  exact: "limit",
};

const BLOCKS: AnchorUnit[][] = [
  [{ kind: "block", text: "We limit tokens", lines: [0, 1] }],
  [
    { kind: "list-item", text: "First item", lines: [2, 3] },
    { kind: "list-item", text: "Next block", lines: [3, 4] },
  ],
];

const DRAFT: AnchorCapture = {
  anchor: { unit: "block", exact: "tokens", prefix: "We limit ", suffix: "" },
  placement: { block: 0, unit: 0, start: 9, end: 15 },
};

class FakeHighlight {
  public priority = 0;
  public readonly ranges: readonly AbstractRange[];

  public constructor(...ranges: AbstractRange[]) {
    this.ranges = ranges;
  }
}

class PointedHighlights extends Map<string, FakeHighlight> {
  public highlightsFromPoint(): readonly {
    ranges: readonly AbstractRange[];
  }[] {
    return [...this.values()];
  }
}

function Rows({
  mounted,
  onSelect,
  marks = [MARK],
  selected = null,
  draft = null,
  onCapture = null,
}: {
  mounted: boolean;
  onSelect: (threadId: string | null) => void;
  marks?: readonly AnchorMark[];
  selected?: string | null;
  draft?: AnchorCapture | null;
  onCapture?: ((capture: AnchorCapture | null) => void) | null;
}) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const handle = useRef<MeasuredVirtualListHandle>({
    scrollToKey: () => undefined,
    scrollToTop: () => undefined,
    position: () => ({ offset: 0, measured: [] }),
    startOfKey: () => 0,
    firstIndex: () => 0,
    scrollElement: () => scroll.current,
  });
  useAnchorRows({
    root,
    handle,
    marks,
    selected,
    draft,
    blocks: BLOCKS,
    onCapture,
    onSelect,
  });
  return mounted ? (
    <div ref={setRoot}>
      <div ref={scroll} data-testid="list">
        <div data-block="0">
          <p>We limit tokens</p>
        </div>
        <div data-block="1">
          <ul>
            <li>
              First item
              <div data-comment-host="" data-find-skip="">
                <p>Reply text</p>
              </div>
            </li>
            <li>Next block</li>
          </ul>
        </div>
      </div>
    </div>
  ) : null;
}

beforeEach(() => {
  vi.stubGlobal("CSS", { highlights: new PointedHighlights() });
  vi.stubGlobal("Highlight", FakeHighlight);
});

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  vi.unstubAllGlobals();
});

function textOf(text: string): Text {
  const node = document
    .createTreeWalker(screen.getByText(text), NodeFilter.SHOW_TEXT)
    .nextNode();
  if (!(node instanceof Text)) throw new Error(`no text in ${text}`);
  return node;
}

function selectIn(text: string, [start, end]: [number, number]): void {
  act(() => {
    const node = textOf(text);
    document.getSelection()?.setBaseAndExtent(node, start, node, end);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

function rangesOf(name: string): string[] {
  const highlights: unknown = CSS.highlights;
  if (!(highlights instanceof PointedHighlights)) return [];
  return (highlights.get(name)?.ranges ?? []).map((range) => {
    const live = document.createRange();
    live.setStart(range.startContainer, range.startOffset);
    live.setEnd(range.endContainer, range.endOffset);
    return live.toString();
  });
}

it("selects a painted thread on click once the view mounts after the first render", () => {
  const onSelect = vi.fn<(threadId: string | null) => void>();
  const view = render(<Rows mounted={false} onSelect={onSelect} />);

  view.rerender(<Rows mounted onSelect={onSelect} />);
  fireEvent.click(screen.getByTestId("list"));

  expect(onSelect).toHaveBeenCalledWith("thread-1");
});

it("closes the selected thread when its passage is clicked again", () => {
  const onSelect = vi.fn<(threadId: string | null) => void>();
  render(<Rows mounted selected="thread-1" onSelect={onSelect} />);

  fireEvent.click(screen.getByTestId("list"));

  expect(onSelect).toHaveBeenCalledWith(null);
});

it("closes the selected thread when a passage it overlaps is clicked", () => {
  const onSelect = vi.fn<(threadId: string | null) => void>();
  const over: AnchorMark = {
    id: "thread-2",
    placement: { block: 0, unit: 0, start: 3, end: 15 },
    exact: "limit tokens",
  };
  render(
    <Rows
      mounted
      marks={[MARK, over]}
      selected="thread-2"
      onSelect={onSelect}
    />,
  );

  fireEvent.click(screen.getByTestId("list"));

  expect(onSelect).toHaveBeenCalledWith(null);
});

it("reports no empty capture before it reported one, and a selection in a comment host as empty", async () => {
  const onCapture = vi.fn<(capture: AnchorCapture | null) => void>();
  render(<Rows mounted onSelect={() => undefined} onCapture={onCapture} />);

  selectIn("Reply text", [0, 5]);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(onCapture).not.toHaveBeenCalled();

  selectIn("We limit tokens", [9, 15]);
  await vi.waitFor(() => {
    expect(onCapture).toHaveBeenLastCalledWith(DRAFT);
  });

  act(() => {
    document
      .getSelection()
      ?.setBaseAndExtent(textOf("Reply text"), 0, textOf("Next block"), 4);
    document.dispatchEvent(new Event("selectionchange"));
  });
  await vi.waitFor(() => {
    expect(onCapture).toHaveBeenLastCalledWith(null);
  });
  expect(onCapture).toHaveBeenCalledTimes(2);
});

it("paints the draft as active and keeps it out of the clicks", () => {
  const onSelect = vi.fn<(threadId: string | null) => void>();
  render(<Rows mounted marks={[]} draft={DRAFT} onSelect={onSelect} />);

  expect(rangesOf("reader-comment-active")).toEqual(["tokens"]);
  expect(rangesOf("reader-comment")).toEqual([]);
  fireEvent.click(screen.getByTestId("list"));
  expect(onSelect).not.toHaveBeenCalled();
});
