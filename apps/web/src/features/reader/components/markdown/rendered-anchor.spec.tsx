import { act, render, screen, waitFor } from "@testing-library/react";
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
import type {
  EngineRequest,
  EngineResponse,
} from "~/features/reader/lib/engine/engine-protocol";
import { parseDocument } from "~/features/reader/lib/markdown/parse-document";
import type {
  ReaderDocument,
  ReaderLinks,
} from "~/features/reader/lib/reader-document";
import type { AnchorCapture, AnchoredThread } from "~/lib/comment-anchor";

const PROSE = `---
type: plan
status: ready
---

# Plan: rate **limiting** on the \`public\` API

We limit every token to **100 requests** per minute, counted in [Redis](https://redis.io), with \\*escaped\\* marks and an emoji 🚦 here.
A soft break continues the paragraph, with a no-break space.
A hard break ends here
and the line goes on. Raw <br> stays text.

> [!NOTE]
> Ready for review, nothing is on yet.

> A plain quote
> on two lines.

![A diagram](diagram.png) then text after the image.

- [x] Unit tests pass: \`pnpm test\`
- [ ] Types check

- first item
- second item
  - nested *item*
  - nested again
- third item

- tight before the fence
  \`\`\`ts
  const x = 1;
  \`\`\`
  tight after the fence

1. loose item

   with a second paragraph

2. loose two

| Option | Keys | Note |
| --- | ---: | --- |
| **Fixed window** | 1 | |
| Sliding | 2 | about \`1.1×\` |

\`\`\`text
src/api/public/
  ├── router.ts      mounts the limiter

\`\`\`

    indented code
      with leading spaces

#### Automated

Last paragraph.
`;

const CHANGE = `# Plan

### \`src/api/public/router.ts\`

The limiter is mounted right after \`auth()\`.

\`\`\`diff
@@ -12,7 +12,8 @@ export function createPublicRouter(deps: Deps) {
   const router = createRouter();
-  router.use(auth());
+  router.use(auth({ required: true }));
~  router.use(rateLimit(deps.redis));
   router.mount(publicRoutes(deps));
\`\`\`
`;

const TWICE = `# Limits

The window is short. The window is short again.

Every token is counted in Redis.
`;

const LINKS: ReaderLinks = {
  resolvePaths: () => Promise.resolve(new Map()),
  onOpenPath: () => undefined,
  onOpenLink: () => undefined,
  editorName: "Zed",
};

const workers: FakeWorker[] = [];
const holding = { anchors: false };
const painted = new Map<string, FakeHighlight>();

class FakeWorker extends EventTarget {
  public readonly received: EngineRequest[] = [];
  public held: EngineResponse[] | null = holding.anchors ? [] : null;
  private readonly handle = createEngineHandler();

  public constructor() {
    super();
    workers.push(this);
  }

  public postMessage(request: EngineRequest): void {
    this.received.push(request);
    void this.handle(request).then((reply) => {
      if (this.held !== null && reply.response.kind === "anchored") {
        this.held.push(reply.response);
        return;
      }
      this.dispatchEvent(new MessageEvent("message", { data: reply.response }));
    });
  }

  public release(): void {
    const held = this.held ?? [];
    this.held = null;
    for (const response of held) {
      this.dispatchEvent(new MessageEvent("message", { data: response }));
    }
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

function documentOf(name: string, text: string): ReaderDocument {
  return {
    id: `t1/${name}`,
    name,
    path: name,
    text,
    fingerprint: `${name}@${text.length}`,
  };
}

function readerProps(document: ReaderDocument) {
  return {
    document,
    view: "rendered" as const,
    lines: null,
    initialAnchor: null,
    onAnchorChange: () => undefined,
    links: LINKS,
  };
}

function anchor(exact: string): QuoteAnchor {
  return { unit: "block", exact, prefix: null, suffix: null };
}

function recorder() {
  const calls: ReadonlyMap<string, AnchoredThread | null>[] = [];
  const captures: (AnchorCapture | null)[] = [];
  const placed: string[] = [];
  return {
    calls,
    captures,
    placed,
    comments: (
      threads: ReaderComments["threads"],
      sent: ReaderComments["sent"] = null,
    ): ReaderComments => ({
      threads,
      selected: null,
      unread: new Set(),
      draft: null,
      sent,
      onSelect: () => undefined,
      onHost: () => undefined,
      outdated: false,
      onEnd: () => undefined,
      selectedOutdated: false,
      onAnchored: (anchored) => {
        calls.push(anchored);
      },
      onPlaced: (threadId) => {
        placed.push(threadId);
      },
      onCapture: (capture) => {
        captures.push(capture);
      },
    }),
  };
}

function select(
  [anchorNode, anchorOffset]: [Node, number],
  [focusNode, focusOffset]: [Node, number],
): void {
  act(() => {
    document
      .getSelection()
      ?.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

function firstTextIn(element: Element): Text {
  const node = document
    .createTreeWalker(element, NodeFilter.SHOW_TEXT)
    .nextNode();
  if (!(node instanceof Text)) throw new Error("no text node");
  return node;
}

async function textOfElement(text: string): Promise<Text> {
  return firstTextIn(await screen.findByText(text));
}

function paintedText(): string[] {
  return (painted.get("reader-comment")?.ranges ?? []).map((range) => {
    const live = document.createRange();
    live.setStart(range.startContainer, range.startOffset);
    live.setEnd(range.endContainer, range.endOffset);
    return live.toString();
  });
}

function anchorRequests(): number {
  return workers.reduce(
    (count, worker) =>
      count +
      worker.received.filter((request) => request.kind === "anchor").length,
    0,
  );
}

async function freshReader() {
  vi.resetModules();
  return import("~/features/reader/components/markdown-reader");
}

beforeAll(async () => {
  await import("~/features/reader/components/markdown-reader");
}, 60_000);

beforeEach(() => {
  workers.length = 0;
  holding.anchors = false;
  painted.clear();
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("CSS", { highlights: painted });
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

describe("the anchor units of the rendered reader", () => {
  it.each([
    ["prose.md", PROSE],
    ["change.md", CHANGE],
    ["twice.md", TWICE],
  ])(
    "reads in %s the same unit text from the tokens as from the DOM",
    async (name, text) => {
      const { MarkdownReader } = await freshReader();
      render(<MarkdownReader {...readerProps(documentOf(name, text))} />);
      await screen.findByRole("heading", { level: 1 });
      const { blocks } = parseDocument(text);
      const reader = screen.getByRole("document", { name });
      expect(unitRootsOf(reader).map((root) => unitTextOf(root).text)).toEqual(
        blocks.flatMap((block) => block.units.map((unit) => unit.text)),
      );
    },
  );
});

describe("MarkdownReader with comments", () => {
  it("paints the anchored quotes and reports positions and Source lines", async () => {
    const { MarkdownReader } = await freshReader();
    const { calls, comments } = recorder();
    render(
      <MarkdownReader
        {...readerProps(documentOf("twice.md", TWICE))}
        comments={comments([
          { id: "one", anchor: anchor("counted in Redis") },
          {
            id: "two",
            anchor: { ...anchor("The window"), prefix: "short. " },
          },
          { id: "gone", anchor: anchor("no longer in the document") },
        ])}
      />,
    );
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    expect(Object.fromEntries(calls[0] ?? [])).toEqual({
      one: {
        placement: { block: 2, unit: 0, start: 15, end: 31 },
        source: { line: 5, columns: [15, 31] },
      },
      two: {
        placement: { block: 1, unit: 0, start: 21, end: 31 },
        source: { line: 3, columns: [21, 31] },
      },
      gone: null,
    });
    await waitFor(() => {
      expect(paintedText()).toEqual(["The window", "counted in Redis"]);
    });
    expect(painted.get("reader-comment")?.priority).toBe(0);
  });

  it("publishes nothing before the worker answers for the current document", async () => {
    const { MarkdownReader } = await freshReader();
    const { calls, comments } = recorder();
    const threads = [{ id: "one", anchor: anchor("counted in Redis") }];
    holding.anchors = true;
    render(
      <MarkdownReader
        {...readerProps(documentOf("twice.md", TWICE))}
        comments={comments(threads)}
      />,
    );
    await screen.findByRole("heading", { level: 1 });
    const [worker] = workers;
    if (worker === undefined) throw new Error("no worker");
    await waitFor(() => {
      expect(worker.held).toHaveLength(1);
    });
    expect(calls).toHaveLength(0);
    expect(painted.has("reader-comment")).toBe(false);
    act(() => {
      worker.release();
    });
    await waitFor(() => {
      expect(paintedText()).toEqual(["counted in Redis"]);
      expect(calls).toHaveLength(1);
    });
  });

  it("paints again when a row changes, dropping a quote its text no longer holds", async () => {
    const { MarkdownReader } = await freshReader();
    const { comments } = recorder();
    render(
      <MarkdownReader
        {...readerProps(documentOf("twice.md", TWICE))}
        comments={comments([{ id: "one", anchor: anchor("counted in Redis") }])}
      />,
    );
    await waitFor(() => {
      expect(paintedText()).toEqual(["counted in Redis"]);
    });
    act(() => {
      screen.getByText("Every token is counted in Redis.").textContent =
        "Every token is now counted in Redis.";
    });
    await waitFor(() => {
      expect(painted.has("reader-comment")).toBe(false);
    });
  });

  it("ignores the answer for a document that changed meanwhile", async () => {
    const { MarkdownReader } = await freshReader();
    const { calls, comments } = recorder();
    const threads = comments([
      { id: "one", anchor: anchor("counted in Redis") },
    ]);
    holding.anchors = true;
    const { rerender } = render(
      <MarkdownReader
        {...readerProps(documentOf("twice.md", TWICE))}
        comments={threads}
      />,
    );
    const [worker] = workers;
    if (worker === undefined) throw new Error("no worker");
    await waitFor(() => {
      expect(worker.held).toHaveLength(1);
    });
    rerender(
      <MarkdownReader
        {...readerProps(
          documentOf(
            "twice.md",
            TWICE.replace("# Limits\n", "# Limits\n\nFirst.\n"),
          ),
        )}
        comments={threads}
      />,
    );
    await waitFor(() => {
      expect(worker.held).toHaveLength(2);
    });
    act(() => {
      worker.release();
    });
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    expect(calls[0]?.get("one")?.placement.block).toBe(3);
  });

  it("keeps the other highlights and sends nothing when a thread goes, nor for zero threads", async () => {
    const { MarkdownReader } = await freshReader();
    const { calls, comments } = recorder();
    const props = readerProps(documentOf("twice.md", TWICE));
    const { rerender } = render(
      <MarkdownReader
        {...props}
        comments={comments([
          { id: "one", anchor: anchor("counted in Redis") },
          { id: "two", anchor: anchor("Limits") },
        ])}
      />,
    );
    await waitFor(() => {
      expect(paintedText()).toEqual(["Limits", "counted in Redis"]);
    });
    const sent = anchorRequests();
    rerender(
      <MarkdownReader
        {...props}
        comments={comments([{ id: "one", anchor: anchor("counted in Redis") }])}
      />,
    );
    await waitFor(() => {
      expect(paintedText()).toEqual(["counted in Redis"]);
    });
    expect([...(calls.at(-1)?.keys() ?? [])]).toEqual(["one"]);
    rerender(<MarkdownReader {...props} comments={comments([])} />);
    await waitFor(() => {
      expect(calls.at(-1)?.size).toBe(0);
    });
    expect(painted.has("reader-comment")).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(anchorRequests()).toBe(sent);
  });

  it("places a new thread from its capture without waiting for the worker, keeping the others", async () => {
    const { MarkdownReader } = await freshReader();
    const { calls, placed, comments } = recorder();
    const props = readerProps(documentOf("twice.md", TWICE));
    const one = { id: "one", anchor: anchor("counted in Redis") };
    const { rerender } = render(
      <MarkdownReader {...props} comments={comments([one])} />,
    );
    await waitFor(() => {
      expect(paintedText()).toEqual(["counted in Redis"]);
    });
    const [worker] = workers;
    if (worker === undefined) throw new Error("no worker");
    worker.held = [];
    const placement = { block: 0, unit: 0, start: 0, end: 6 };
    rerender(
      <MarkdownReader
        {...props}
        comments={comments([one, { id: "new", anchor: anchor("Limits") }], {
          threadId: "new",
          placement,
        })}
      />,
    );
    await waitFor(() => {
      expect(paintedText()).toEqual(["Limits", "counted in Redis"]);
    });
    expect(calls.at(-1)?.get("new")?.placement).toEqual(placement);
    expect(worker.held).toHaveLength(1);
    expect(placed).toEqual([]);
    act(() => {
      worker.release();
    });
    await waitFor(() => {
      expect(anchorRequests()).toBe(2);
    });
    await waitFor(() => {
      expect(placed).toEqual(["new"]);
    });
    expect(paintedText()).toEqual(["Limits", "counted in Redis"]);
  });

  it("sends nothing again for equal threads in a new array", async () => {
    const { MarkdownReader } = await freshReader();
    const { calls, comments } = recorder();
    const props = readerProps(documentOf("twice.md", TWICE));
    const { rerender } = render(
      <MarkdownReader
        {...props}
        comments={comments([{ id: "one", anchor: anchor("counted in Redis") }])}
      />,
    );
    await waitFor(() => {
      expect(paintedText()).toEqual(["counted in Redis"]);
    });
    const sent = anchorRequests();
    rerender(
      <MarkdownReader
        {...props}
        comments={comments([{ id: "one", anchor: anchor("counted in Redis") }])}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(anchorRequests()).toBe(sent);
    expect(calls).toHaveLength(1);
    expect(paintedText()).toEqual(["counted in Redis"]);
  });

  it("clears its highlight when the reader unmounts", async () => {
    const { MarkdownReader } = await freshReader();
    const { comments } = recorder();
    const { unmount } = render(
      <MarkdownReader
        {...readerProps(documentOf("twice.md", TWICE))}
        comments={comments([{ id: "one", anchor: anchor("counted in Redis") }])}
      />,
    );
    await waitFor(() => {
      expect(paintedText()).toEqual(["counted in Redis"]);
    });
    unmount();
    expect(painted.has("reader-comment")).toBe(false);
  });

  it("still reports the anchors where the page has no highlight API", async () => {
    vi.stubGlobal("CSS", {});
    const { MarkdownReader } = await freshReader();
    const { calls, comments } = recorder();
    render(
      <MarkdownReader
        {...readerProps(documentOf("twice.md", TWICE))}
        comments={comments([{ id: "one", anchor: anchor("counted in Redis") }])}
      />,
    );
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    expect(calls[0]?.get("one")?.placement.block).toBe(2);
  });

  it("sends no anchor request without comments", async () => {
    const { MarkdownReader } = await freshReader();
    render(<MarkdownReader {...readerProps(documentOf("twice.md", TWICE))} />);
    await screen.findByRole("heading", { level: 1 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(anchorRequests()).toBe(0);
    expect(painted.has("reader-comment")).toBe(false);
  });

  it("paints the find highlights above the comment highlight", async () => {
    const { pageHighlights } = await import("~/features/reader/lib/find/paint");
    const registry = pageHighlights();
    registry?.set("reader-comment", []);
    registry?.set("reader-find", []);
    registry?.set("reader-find-current", []);
    expect(
      [...painted].map(([name, highlight]) => [name, highlight.priority]),
    ).toEqual([
      ["reader-comment", 0],
      ["reader-find", 1],
      ["reader-find-current", 1],
    ]);
  });
});

const MANY = Array.from(
  { length: 300 },
  (_, index) => `Paragraph ${index} says hello.`,
).join("\n\n");

describe("MarkdownReader capturing a selection", () => {
  it("captures the selected quote and its position, in both directions", async () => {
    const { MarkdownReader } = await freshReader();
    const { captures, comments } = recorder();
    render(
      <MarkdownReader
        {...readerProps(documentOf("twice.md", TWICE))}
        comments={comments([])}
      />,
    );
    const text = await textOfElement("Every token is counted in Redis.");
    const expected: AnchorCapture = {
      anchor: {
        unit: "block",
        exact: "counted in Redis",
        prefix: "Every token is ",
        suffix: ".",
      },
      placement: { block: 2, unit: 0, start: 15, end: 31 },
    };
    select([text, 15], [text, 31]);
    await waitFor(() => {
      expect(captures.at(-1)).toEqual(expected);
    });
    select([text, 0], [text, 0]);
    await waitFor(() => {
      expect(captures.at(-1)).toBeNull();
    });
    select([text, 31], [text, 15]);
    await waitFor(() => {
      expect(captures.at(-1)).toEqual(expected);
    });
    act(() => {
      document.getSelection()?.removeAllRanges();
      document.dispatchEvent(new Event("selectionchange"));
    });
    await waitFor(() => {
      expect(captures.at(-1)).toBeNull();
    });
  });

  it("captures nothing for a selection that starts outside the reader", async () => {
    const { MarkdownReader } = await freshReader();
    const { captures, comments } = recorder();
    const outside = document.createElement("p");
    outside.textContent = "outside";
    document.body.append(outside);
    render(
      <MarkdownReader
        {...readerProps(documentOf("twice.md", TWICE))}
        comments={comments([])}
      />,
    );
    const text = await textOfElement("Every token is counted in Redis.");
    select([text, 0], [text, 5]);
    await waitFor(() => {
      expect(captures.at(-1)?.anchor.exact).toBe("Every");
    });
    const away = firstTextIn(outside);
    select([away, 0], [away, 3]);
    await waitFor(() => {
      expect(captures.at(-1)).toBeNull();
    });
    outside.remove();
  });

  it("anchors a captured short quote back on the occurrence it was taken from", async () => {
    const { MarkdownReader } = await freshReader();
    const { calls, captures, comments } = recorder();
    const props = readerProps(documentOf("twice.md", TWICE));
    const { rerender } = render(
      <MarkdownReader {...props} comments={comments([])} />,
    );
    const text = await textOfElement(
      "The window is short. The window is short again.",
    );
    select([text, 21], [text, 31]);
    await waitFor(() => {
      expect(captures.at(-1)?.anchor.exact).toBe("The window");
    });
    const captured = captures.at(-1);
    if (captured === undefined || captured === null)
      throw new Error("no capture");
    expect(captured.placement).toEqual({
      block: 1,
      unit: 0,
      start: 21,
      end: 31,
    });
    rerender(
      <MarkdownReader
        {...props}
        comments={comments([{ id: "one", anchor: captured.anchor }])}
      />,
    );
    await waitFor(() => {
      expect(calls.at(-1)?.get("one")?.placement).toEqual(captured.placement);
    });
  });

  it("leaves a captured quote outdated once the document loses it or holds it twice", async () => {
    const { MarkdownReader } = await freshReader();
    const { calls, captures, comments } = recorder();
    const { rerender } = render(
      <MarkdownReader
        {...readerProps(documentOf("twice.md", TWICE))}
        comments={comments([])}
      />,
    );
    const text = await textOfElement("Every token is counted in Redis.");
    select([text, 15], [text, 31]);
    await waitFor(() => {
      expect(captures.at(-1)?.anchor.exact).toBe("counted in Redis");
    });
    const captured = captures.at(-1);
    if (captured === undefined || captured === null)
      throw new Error("no capture");
    const threads = comments([{ id: "one", anchor: captured.anchor }]);
    for (const rewritten of [
      TWICE.replace("Redis", "Postgres"),
      `${TWICE}\nEvery token is counted in Redis.\n`,
    ]) {
      rerender(
        <MarkdownReader
          {...readerProps(documentOf("twice.md", rewritten))}
          comments={threads}
        />,
      );
      const seen = calls.length;
      await waitFor(() => {
        expect(calls.length).toBeGreaterThan(seen);
      });
      expect(calls.at(-1)?.get("one")).toBeNull();
    }
  });

  it("anchors 200 threads in one worker message and paints only the mounted rows", async () => {
    const { MarkdownReader } = await freshReader();
    const { calls, comments } = recorder();
    const threads = Array.from({ length: 200 }, (_, index) => ({
      id: `t${index}`,
      anchor: anchor(`Paragraph ${index} says`),
    }));
    render(
      <MarkdownReader
        {...readerProps(documentOf("many.md", MANY))}
        comments={comments(threads)}
      />,
    );
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    expect(anchorRequests()).toBe(1);
    expect([...(calls[0]?.values() ?? [])].filter(Boolean)).toHaveLength(200);
    const reader = screen.getByRole("document", { name: "many.md" });
    const mounted = unitRootsOf(reader);
    expect(mounted.length).toBeGreaterThan(0);
    expect(mounted.length).toBeLessThan(200);
    await waitFor(() => {
      expect(paintedText()).toHaveLength(mounted.length);
    });
    expect(
      painted
        .get("reader-comment")
        ?.ranges.every((range) => range instanceof StaticRange),
    ).toBe(true);
  });

  it("listens to no selection without comments", async () => {
    const listen = vi.spyOn(document, "addEventListener");
    const { MarkdownReader } = await freshReader();
    render(<MarkdownReader {...readerProps(documentOf("twice.md", TWICE))} />);
    await screen.findByRole("heading", { level: 1 });
    expect(listen.mock.calls.some(([type]) => type === "selectionchange")).toBe(
      false,
    );
  });
});
