import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { MeasuredVirtualListHandle } from "~/components/virtual-list";
import { useLineMarks } from "~/features/reader/hooks/use-line-marks";
import {
  lineAttribute,
  type SourceComments,
  type SourceMark,
} from "~/features/reader/lib/anchor/line-marks";

const MARKS: readonly SourceMark[] = [
  { id: "t1", line: 1, columns: [3, 8], exact: "limit" },
  { id: "t2", line: 2, columns: [4, 8], exact: "plan" },
  { id: "t3", line: 3, columns: null, exact: "**bold** text" },
  { id: "t9", line: 9, columns: [0, 4], exact: "far " },
];

const LINES: Record<number, string> = {
  1: "We limit every token",
  2: "the plan holds",
  3: "a **bold** text",
  9: "far away",
};

const scrollElement = { available: true };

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

function Lines({
  mounted,
  coloured = false,
  host = null,
  comments,
}: {
  mounted: readonly number[];
  coloured?: boolean;
  host?: string | null;
  comments: SourceComments | null;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const handle = useRef<MeasuredVirtualListHandle>({
    scrollToKey: () => undefined,
    scrollToTop: () => undefined,
    position: () => ({ offset: 0, measured: [] }),
    startOfKey: () => 0,
    firstIndex: () => 0,
    scrollElement: () => (scrollElement.available ? scroll.current : null),
  });
  useLineMarks({ handle, comments });
  return (
    <div ref={scroll} data-testid="list">
      {host === null ? null : (
        <div data-comment-host="">
          <p>{host}</p>
          {host.length > 5 ? <br /> : null}
        </div>
      )}
      {mounted.map((line) => (
        <div key={line}>
          <span aria-hidden="true">{line}</span>
          <span {...lineAttribute(line)}>
            {coloured && line === 1 ? (
              <>
                We <span data-ink="1">limit</span> every token
              </>
            ) : (
              LINES[line]
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

function commentsOf(overrides: Partial<SourceComments> = {}): SourceComments {
  return {
    marks: MARKS,
    selected: null,
    unread: new Set(),
    outdated: false,
    onSelect: () => undefined,
    onHost: () => undefined,
    onEnd: () => undefined,
    selectedOutdated: false,
    ...overrides,
  };
}

function textOf(text: string): Text {
  const node = document
    .createTreeWalker(screen.getByText(text), NodeFilter.SHOW_TEXT)
    .nextNode();
  if (!(node instanceof Text)) throw new Error(`no text in ${text}`);
  return node;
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

beforeEach(() => {
  vi.stubGlobal("CSS", { highlights: new PointedHighlights() });
  vi.stubGlobal("Highlight", FakeHighlight);
});

afterEach(() => {
  scrollElement.available = true;
  document.getSelection()?.removeAllRanges();
  vi.unstubAllGlobals();
});

it("paints the quotes of the mounted lines only", () => {
  render(<Lines mounted={[1, 2, 3]} comments={commentsOf()} />);

  expect(rangesOf("reader-comment")).toEqual(["limit", "plan"]);
  expect(rangesOf("reader-comment-active")).toEqual([]);
});

it("paints the selected thread as active", () => {
  render(<Lines mounted={[1, 2]} comments={commentsOf({ selected: "t2" })} />);

  expect(rangesOf("reader-comment")).toEqual(["limit"]);
  expect(rangesOf("reader-comment-active")).toEqual(["plan"]);
});

it("paints again once a line mounts or its colours arrive", async () => {
  const comments = commentsOf();
  const view = render(<Lines mounted={[1]} comments={comments} />);
  expect(rangesOf("reader-comment")).toEqual(["limit"]);

  view.rerender(<Lines mounted={[1, 9]} comments={comments} />);
  await vi.waitFor(() => {
    expect(rangesOf("reader-comment")).toEqual(["limit", "far "]);
  });

  view.rerender(<Lines mounted={[1, 9]} coloured comments={comments} />);
  const ink = textOf("limit");
  await vi.waitFor(() => {
    const highlights: unknown = CSS.highlights;
    if (!(highlights instanceof PointedHighlights)) throw new Error("none");
    expect(highlights.get("reader-comment")?.ranges[0]?.startContainer).toBe(
      ink,
    );
  });
});

it("clears its highlights once the lines unmount", () => {
  const view = render(<Lines mounted={[1, 2]} comments={commentsOf()} />);
  view.unmount();

  expect(rangesOf("reader-comment")).toEqual([]);
});

it("clears its highlights once no thread is left", () => {
  const view = render(<Lines mounted={[1, 2]} comments={commentsOf()} />);
  view.rerender(<Lines mounted={[1, 2]} comments={null} />);

  expect(rangesOf("reader-comment")).toEqual([]);
});

it("selects the thread of a clicked quote, but not while text is selected", () => {
  const onSelect = vi.fn<(threadId: string | null) => void>();
  render(
    <Lines
      mounted={[1]}
      comments={commentsOf({ onSelect, marks: MARKS.slice(0, 1) })}
    />,
  );

  act(() => {
    const text = textOf("We limit every token");
    document.getSelection()?.setBaseAndExtent(text, 0, text, 2);
  });
  fireEvent.click(screen.getByTestId("list"));
  expect(onSelect).not.toHaveBeenCalled();

  act(() => {
    document.getSelection()?.removeAllRanges();
  });
  fireEvent.click(screen.getByTestId("list"));
  expect(onSelect).toHaveBeenCalledWith("t1");
});

it("closes the selected thread when its quote is clicked again", () => {
  const onSelect = vi.fn<(threadId: string | null) => void>();
  render(
    <Lines
      mounted={[1]}
      comments={commentsOf({
        onSelect,
        marks: MARKS.slice(0, 1),
        selected: "t1",
      })}
    />,
  );

  fireEvent.click(screen.getByTestId("list"));
  expect(onSelect).toHaveBeenCalledWith(null);
});

it("closes the selected thread on Escape, and lets Escape through when none is open", () => {
  const onSelect = vi.fn<(threadId: string | null) => void>();
  const view = render(
    <Lines mounted={[1]} comments={commentsOf({ onSelect })} />,
  );

  const open = fireEvent.keyDown(screen.getByTestId("list"), {
    key: "Escape",
  });
  expect(open).toBe(true);
  expect(onSelect).not.toHaveBeenCalled();

  view.rerender(
    <Lines mounted={[1]} comments={commentsOf({ onSelect, selected: "t1" })} />,
  );
  const closed = fireEvent.keyDown(screen.getByTestId("list"), {
    key: "Escape",
  });
  expect(closed).toBe(false);
  expect(onSelect).toHaveBeenCalledWith(null);
});

function registry(): PointedHighlights {
  const highlights: unknown = CSS.highlights;
  if (!(highlights instanceof PointedHighlights)) throw new Error("none");
  return highlights;
}

async function settled(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

it("listens and paints once the scroll element shows up after the first commit", () => {
  scrollElement.available = false;
  const onSelect = vi.fn<(threadId: string | null) => void>();
  const comments = commentsOf({ onSelect, marks: MARKS.slice(0, 1) });
  const view = render(<Lines mounted={[1]} comments={comments} />);
  expect(rangesOf("reader-comment")).toEqual([]);

  scrollElement.available = true;
  view.rerender(<Lines mounted={[1]} comments={comments} />);
  expect(rangesOf("reader-comment")).toEqual(["limit"]);
  fireEvent.click(screen.getByTestId("list"));
  expect(onSelect).toHaveBeenCalledWith("t1");
});

it("does not paint again while a thread host under a line changes", async () => {
  const comments = commentsOf();
  const view = render(
    <Lines mounted={[1, 2]} host="draft" comments={comments} />,
  );
  const query = vi.spyOn(screen.getByTestId("list"), "querySelectorAll");

  view.rerender(
    <Lines mounted={[1, 2]} host="draft typed" comments={comments} />,
  );
  await settled();
  expect(screen.getByText("draft typed")).toBeInTheDocument();
  expect(query).not.toHaveBeenCalled();
});

it("does not paint again when the mounted lines keep the same quotes", async () => {
  const comments = commentsOf();
  const view = render(<Lines mounted={[1, 2]} comments={comments} />);
  const set = vi.spyOn(registry(), "set");

  view.rerender(<Lines mounted={[1, 2, 4]} comments={comments} />);
  await settled();
  expect(set).not.toHaveBeenCalled();

  view.rerender(<Lines mounted={[1, 2, 4, 9]} comments={comments} />);
  await vi.waitFor(() => {
    expect(rangesOf("reader-comment")).toEqual(["limit", "plan", "far "]);
  });
});

it("marks the list while the pointer is over a quote, and unmarks it on unmount", async () => {
  const view = render(<Lines mounted={[1]} comments={commentsOf()} />);
  const list = screen.getByTestId("list");

  fireEvent.pointerMove(list, { clientX: 4, clientY: 4 });
  await vi.waitFor(() => {
    expect(list).toHaveAttribute("data-comment-hover");
  });

  view.unmount();
  expect(list).not.toHaveAttribute("data-comment-hover");
});

it("paints nothing and does not throw without CSS highlights", () => {
  vi.stubGlobal("CSS", {});
  const onSelect = vi.fn<(threadId: string | null) => void>();

  render(<Lines mounted={[1, 2]} comments={commentsOf({ onSelect })} />);
  fireEvent.click(screen.getByTestId("list"));

  expect(onSelect).not.toHaveBeenCalled();
});
