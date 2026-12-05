import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Activity } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { QuoteAnchor } from "~/features/reader/lib/anchor/quote-anchor";
import type { ReaderComments } from "~/features/reader/lib/anchor/reader-comments";
import {
  unitRootsOf,
  unitTextOf,
} from "~/features/reader/lib/anchor/unit-roots";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import type {
  ReaderDocument,
  ReaderLinks,
} from "~/features/reader/lib/reader-document";

const NOTES = `# Plan

The window is short.

- first item
- second item
  - nested item

\`\`\`ts
const x = 1;
\`\`\`

\`\`\`diff
@@ -1,2 +1,2 @@
-  router.use(auth());
+  router.use(auth({ required: true }));
\`\`\`
`;

const THREADS: ReaderComments["threads"] = [
  { id: "window", anchor: anchorOf("block", "The window") },
  { id: "short", anchor: anchorOf("block", "is short") },
  { id: "item", anchor: anchorOf("list-item", "second item") },
  { id: "code", anchor: anchorOf("code", "const x = 1;") },
  { id: "change", anchor: anchorOf("change", "required: true") },
];

const LINKS: ReaderLinks = {
  resolvePaths: () => Promise.resolve(new Map()),
  onOpenPath: () => undefined,
  onOpenLink: () => undefined,
  editorName: "Zed",
};

const workers: FakeWorker[] = [];
const painted = new Map<string, FakeHighlight>();
const pointed: { ranges: readonly AbstractRange[] } = { ranges: [] };

class FakeWorker extends EventTarget {
  public readonly received: EngineRequest[] = [];
  private readonly handle = createEngineHandler();

  public constructor() {
    super();
    workers.push(this);
  }

  public postMessage(request: EngineRequest): void {
    this.received.push(request);
    void this.handle(request).then((reply) => {
      this.dispatchEvent(new MessageEvent("message", { data: reply.response }));
    });
  }

  public terminate(): void {
    workers.splice(workers.indexOf(this), 1);
  }
}

class FakeHighlight {
  public priority = 0;
  public readonly ranges: readonly AbstractRange[];

  public constructor(...ranges: AbstractRange[]) {
    this.ranges = ranges;
  }
}

class PointedHighlights extends Map<string, FakeHighlight> {
  public override set(name: string, highlight: FakeHighlight): this {
    painted.set(name, highlight);
    return super.set(name, highlight);
  }

  public override delete(name: string): boolean {
    painted.delete(name);
    return super.delete(name);
  }

  public highlightsFromPoint(): readonly {
    ranges: readonly AbstractRange[];
  }[] {
    return pointed.ranges.length === 0 ? [] : [{ ranges: pointed.ranges }];
  }
}

function anchorOf(unit: QuoteAnchor["unit"], exact: string): QuoteAnchor {
  return { unit, exact, prefix: null, suffix: null };
}

function documentOf(text: string, name = "notes.md"): ReaderDocument {
  return {
    id: `t1/${name}`,
    name,
    path: name,
    text,
    fingerprint: `${name}@${text.length}`,
  };
}

function textOf(range: AbstractRange): string {
  const live = document.createRange();
  live.setStart(range.startContainer, range.startOffset);
  live.setEnd(range.endContainer, range.endOffset);
  return live.toString();
}

function paintedText(name: string): string[] {
  return (painted.get(name)?.ranges ?? []).map(textOf).toSorted();
}

function unitRoot(text: string): HTMLElement {
  const reader = screen.getByRole("document", { name: "notes.md" });
  const root = unitRootsOf(reader).find((candidate) =>
    unitTextOf(candidate).text.includes(text),
  );
  if (!(root instanceof HTMLElement)) throw new Error(`no unit "${text}"`);
  return root;
}

function before(
  first: Node | null | undefined,
  then: Node | null | undefined,
): boolean {
  if (
    first === null ||
    first === undefined ||
    then === undefined ||
    then === null
  )
    return false;
  return (
    first.compareDocumentPosition(then) === Node.DOCUMENT_POSITION_FOLLOWING
  );
}

function rowsOnScreen(): Map<string, { row: HTMLElement; top: string }> {
  return new Map(
    [...document.querySelectorAll<HTMLElement>("[data-index]")].map((row) => [
      row.dataset.index ?? "",
      { row, top: row.style.getPropertyValue("--row-top") },
    ]),
  );
}

function anchorRequests(): number {
  return workers.reduce(
    (count, worker) =>
      count +
      worker.received.filter((request) => request.kind === "anchor").length,
    0,
  );
}

function commentsOf({
  selected,
  unread = new Set(),
  onSelect = () => undefined,
  onHost = () => undefined,
  outdated = false,
  onEnd = () => undefined,
}: {
  selected: string | null;
  unread?: ReadonlySet<string>;
  onSelect?: (threadId: string | null) => void;
  onHost?: (under: HTMLElement | null) => void;
  outdated?: boolean;
  onEnd?: (end: HTMLElement | null) => void;
}): ReaderComments {
  return {
    threads: THREADS,
    selected,
    unread,
    draft: null,
    sent: null,
    onSelect,
    onHost,
    outdated,
    onEnd,
    selectedOutdated: false,
    onAnchored: () => undefined,
    onPlaced: () => undefined,
    onCapture: null,
  };
}

async function readerOf() {
  vi.resetModules();
  const { MarkdownReader } =
    await import("~/features/reader/components/markdown-reader");
  return (comments: ReaderComments, document = documentOf(NOTES)) => (
    <MarkdownReader
      document={document}
      view="rendered"
      lines={null}
      initialAnchor={null}
      onAnchorChange={() => undefined}
      links={LINKS}
      comments={comments}
    />
  );
}

beforeAll(async () => {
  await import("~/features/reader/components/markdown-reader");
}, 60_000);

beforeEach(() => {
  workers.length = 0;
  painted.clear();
  pointed.ranges = [];
  document.getSelection()?.removeAllRanges();
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("CSS", { highlights: new PointedHighlights() });
  vi.stubGlobal("Highlight", FakeHighlight);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.dataset.index === undefined ? 800 : 20;
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("comments in the rendered reader", () => {
  it("counts the threads of each unit next to it", async () => {
    const reader = await readerOf();
    render(reader(commentsOf({ selected: null })));

    const paragraph = await screen.findByRole("button", {
      name: "2 comments on this passage",
    });
    expect(paragraph).toHaveAttribute("aria-expanded", "false");
    expect(unitRoot("The window")).toContainElement(paragraph);
    expect(unitTextOf(unitRoot("The window")).text).toBe(
      "The window is short.",
    );

    const counters = screen.getAllByRole("button", {
      name: "1 comment on this passage",
    });
    expect(counters).toHaveLength(3);
    const [item, code, change] = counters;
    expect(unitRoot("second item")).toContainElement(item ?? null);
    expect(unitRoot("nested item")).not.toContainElement(item ?? null);
    expect(before(item, unitRoot("nested item"))).toBe(true);
    expect(unitRoot("const x")).not.toContainElement(code ?? null);
    expect(
      before(code, screen.getAllByRole("button", { name: /copy/i })[0]),
    ).toBe(true);
    expect(before(unitRoot("const x"), change)).toBe(true);
    expect(unitRoot("router.use")).not.toContainElement(change ?? null);
  });

  it("fills the counter of a unit that holds an unread thread with the brand colour", async () => {
    const reader = await readerOf();
    render(reader(commentsOf({ selected: null, unread: new Set(["short"]) })));

    const unread = await screen.findByRole("button", {
      name: "2 comments on this passage, unread",
    });
    expect(unread).toHaveAttribute("data-unread");
    expect(unread).toHaveClass("bg-brand");
    for (const read of screen.getAllByRole("button", {
      name: "1 comment on this passage",
    })) {
      expect(read).not.toHaveAttribute("data-unread");
    }
  });

  it("opens the first thread of a unit from its counter, and closes it", async () => {
    const reader = await readerOf();
    const onSelect = vi.fn<(threadId: string | null) => void>();
    const view = render(reader(commentsOf({ selected: null, onSelect })));

    fireEvent.click(
      await screen.findByRole("button", { name: "2 comments on this passage" }),
    );
    expect(onSelect).toHaveBeenLastCalledWith("window");

    view.rerender(reader(commentsOf({ selected: "short", onSelect })));
    const open = await screen.findByRole("button", {
      name: "2 comments on this passage",
    });
    await waitFor(() => {
      expect(open).toHaveAttribute("aria-expanded", "true");
    });
    fireEvent.click(open);
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it("publishes a host right under the open unit", async () => {
    const reader = await readerOf();
    const onHost = vi.fn<(under: HTMLElement | null) => void>();
    render(reader(commentsOf({ selected: "window", onHost })));

    await waitFor(() => {
      expect(onHost).toHaveBeenLastCalledWith(expect.any(HTMLElement));
    });
    const host = onHost.mock.lastCall?.[0] ?? null;
    expect(host).toHaveAttribute("data-comment-host");
    expect(unitRoot("The window")).not.toContainElement(host);
    expect(before(unitRoot("The window"), host)).toBe(true);
    expect(before(host, unitRoot("first item"))).toBe(true);
  });

  it("publishes the host of a list item inside it, before its nested list", async () => {
    const reader = await readerOf();
    const onHost = vi.fn<(under: HTMLElement | null) => void>();
    const view = render(reader(commentsOf({ selected: "item", onHost })));

    await waitFor(() => {
      expect(unitRoot("second item")).toContainElement(
        onHost.mock.lastCall?.[0] ?? null,
      );
    });
    const host = onHost.mock.lastCall?.[0] ?? null;
    expect(host).toHaveAttribute("data-comment-host");
    expect(before(host, unitRoot("nested item"))).toBe(true);
    expect(unitTextOf(unitRoot("second item")).text).toBe("second item");

    view.rerender(reader(commentsOf({ selected: null, onHost })));
    await waitFor(() => {
      expect(onHost).toHaveBeenLastCalledWith(null);
    });
    expect(host).not.toBeInTheDocument();
  });

  it("publishes a host after the last block only while a thread is outdated", async () => {
    const reader = await readerOf();
    const onEnd = vi.fn<(end: HTMLElement | null) => void>();
    const view = render(reader(commentsOf({ selected: null, onEnd })));
    await screen.findByRole("button", { name: "2 comments on this passage" });
    expect(onEnd).not.toHaveBeenCalled();

    view.rerender(
      reader(commentsOf({ selected: null, outdated: true, onEnd })),
    );

    await waitFor(() => {
      expect(onEnd).toHaveBeenLastCalledWith(expect.any(HTMLElement));
    });
    const end = onEnd.mock.lastCall?.[0] ?? null;
    expect(end).toHaveAttribute("data-comment-host");
    expect(end).toHaveAttribute("data-find-skip");
    expect(before(unitRoot("router.use"), end)).toBe(true);

    view.rerender(reader(commentsOf({ selected: null, onEnd })));
    await waitFor(() => {
      expect(onEnd.mock.lastCall?.[0]).toBeNull();
    });
    expect(end).not.toBeInTheDocument();
  });

  it("keeps every block in place when a resolve closes its card and the outdated section", async () => {
    const reader = await readerOf();
    const view = render(
      reader(commentsOf({ selected: "window", outdated: true })),
    );
    await screen.findByRole("button", {
      name: "2 comments on this passage",
      expanded: true,
    });
    const shown = rowsOnScreen();
    expect(shown.size).toBeGreaterThan(1);

    view.rerender(reader(commentsOf({ selected: null })));

    await screen.findByRole("button", {
      name: "2 comments on this passage",
      expanded: false,
    });
    await waitFor(() => {
      expect(rowsOnScreen().size).toBe(shown.size - 1);
    });
    const after = rowsOnScreen();
    for (const [index, { row, top }] of after) {
      expect(row).toBe(shown.get(index)?.row);
      expect(top).toBe(shown.get(index)?.top);
    }
  });

  it("closes the open thread on Escape, and lets Escape through when none is open", async () => {
    const reader = await readerOf();
    const onSelect = vi.fn<(threadId: string | null) => void>();
    const view = render(reader(commentsOf({ selected: "window", onSelect })));
    const shown = await screen.findByRole("document");

    const closing = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    fireEvent(shown, closing);
    expect(onSelect).toHaveBeenCalledWith(null);
    expect(closing.defaultPrevented).toBe(true);

    onSelect.mockClear();
    view.rerender(reader(commentsOf({ selected: null, onSelect })));
    const passing = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    fireEvent(shown, passing);
    expect(onSelect).not.toHaveBeenCalled();
    expect(passing.defaultPrevented).toBe(false);
  });

  it("paints the selected thread apart from the others", async () => {
    const reader = await readerOf();
    const view = render(reader(commentsOf({ selected: null })));

    await waitFor(() => {
      expect(paintedText("reader-comment")).toContain("The window");
    });
    expect(painted.has("reader-comment-active")).toBe(false);

    view.rerender(reader(commentsOf({ selected: "short" })));

    await waitFor(() => {
      expect(paintedText("reader-comment-active")).toEqual(["is short"]);
    });
    expect(paintedText("reader-comment")).not.toContain("is short");
    expect(paintedText("reader-comment")).toContain("The window");
  });

  it("selects the thread of a painted passage on click", async () => {
    const reader = await readerOf();
    const onSelect = vi.fn<(threadId: string | null) => void>();
    render(reader(commentsOf({ selected: null, onSelect })));
    await waitFor(() => {
      expect(paintedText("reader-comment")).toContain("second item");
    });

    pointed.ranges = [];
    fireEvent.click(screen.getByText("first item"));
    expect(onSelect).not.toHaveBeenCalled();

    pointed.ranges = (painted.get("reader-comment")?.ranges ?? []).filter(
      (range) => textOf(range) === "second item",
    );
    fireEvent.click(screen.getByText(/^second item/));
    expect(onSelect).toHaveBeenCalledWith("item");
  });

  it("clears its paint when it unmounts", async () => {
    const reader = await readerOf();
    const view = render(reader(commentsOf({ selected: "short" })));
    await waitFor(() => {
      expect(painted.has("reader-comment-active")).toBe(true);
    });

    view.unmount();

    expect(painted.has("reader-comment")).toBe(false);
    expect(painted.has("reader-comment-active")).toBe(false);
  });

  it("asks the worker once for the same document", async () => {
    const reader = await readerOf();
    const view = render(reader(commentsOf({ selected: null })));
    await waitFor(() => {
      expect(anchorRequests()).toBe(1);
    });

    view.rerender(reader(commentsOf({ selected: "window" })));

    await waitFor(() => {
      expect(paintedText("reader-comment-active")).toEqual(["The window"]);
    });
    expect(anchorRequests()).toBe(1);
  });

  it("clears the hidden tab's paint and repaints the shown one without asking the worker", async () => {
    const reader = await readerOf();
    const tabs = (shown: "notes.md" | "other.md") => (
      <>
        <Activity mode={shown === "notes.md" ? "visible" : "hidden"}>
          {reader(commentsOf({ selected: "window" }))}
        </Activity>
        <Activity mode={shown === "other.md" ? "visible" : "hidden"}>
          {reader(
            {
              ...commentsOf({ selected: null }),
              threads: [{ id: "lone", anchor: anchorOf("block", "lone") }],
            },
            documentOf("# Other\n\nA lone remark.\n", "other.md"),
          )}
        </Activity>
      </>
    );
    const view = render(tabs("notes.md"));
    await waitFor(() => {
      expect(paintedText("reader-comment-active")).toEqual(["The window"]);
    });

    view.rerender(tabs("other.md"));
    await waitFor(() => {
      expect(paintedText("reader-comment")).toEqual(["lone"]);
    });
    expect(painted.has("reader-comment-active")).toBe(false);
    const asked = anchorRequests();

    view.rerender(tabs("notes.md"));
    await waitFor(() => {
      expect(paintedText("reader-comment-active")).toEqual(["The window"]);
    });
    expect(paintedText("reader-comment")).not.toContain("lone");
    expect(anchorRequests()).toBe(asked);
  });
});
