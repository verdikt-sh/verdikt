import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { ReaderComments } from "~/features/reader/lib/anchor/reader-comments";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import type {
  ReaderDocument,
  ReaderLinks,
  ReaderView,
} from "~/features/reader/lib/reader-document";

const PLAN = `---
type: plan
status: ready
date: 2026-11-13
branch: alex/rate-limiting-on-the-public
commit: 4f2a9c1e7b3d5a8c0e6f1b2d9a7c4e3f5b8d0a61
---

# Plan: rate limiting on the public API

> [!NOTE]
> Ready for review. Phase 1 is implemented behind \`RATE_LIMIT_ENABLED\`; nothing is on in production yet.

We limit every API token to **100 requests per minute**, counted in Redis, and we tell clients where they stand with the standard \`RateLimit\` headers.

## A fixed window per token is enough for now

| Option | Redis keys per token | Burst at the boundary | Cost per request |
| --- | ---: | ---: | --- |
| **Fixed window** | 1 | up to 2× | 1 round trip |
| Sliding window counter | 2 | about 1.1× | 1 round trip, pipelined |

\`\`\`text
src/api/public/
├── router.ts                  mounts the limiter after auth()
└── middleware/
    └── rate-limit.ts          new: the window arithmetic
\`\`\`

#### Automated

- [x] Unit tests pass: \`pnpm --filter api test src/api/public/middleware\`
- [ ] Types check: \`pnpm typecheck\`

<div onclick="steal()">Raw HTML stays text</div>
`;

const TASK = `Add rate limiting to the public API: 100 requests per minute per token, with the RateLimit headers.
`;

const LINKS: ReaderLinks = {
  resolvePaths: () => Promise.resolve(new Map()),
  onOpenPath: () => undefined,
  onOpenLink: () => undefined,
  editorName: "Zed",
};

const workers: FakeWorker[] = [];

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

class BrokenWorker extends FakeWorker {
  public override postMessage(request: EngineRequest): void {
    this.received.push(request);
    queueMicrotask(() => this.dispatchEvent(new Event("error")));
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

function research(lines: number): string {
  const text: string[] = ["# Research: rate limiting on the public API", ""];
  for (let index = 1; text.length < lines; index += 1) {
    text.push(
      index % 10 === 0
        ? `## Group ${index}`
        : `Paragraph ${index} reads the router, the auth middleware and every handler.`,
      "",
    );
  }
  return text.join("\n");
}

function readerProps(document: ReaderDocument, view: ReaderView) {
  return {
    document,
    view,
    lines: null,
    initialAnchor: null,
    onAnchorChange: () => undefined,
    links: LINKS,
  };
}

function parses(): number {
  return workers.reduce(
    (count, worker) =>
      count +
      worker.received.filter((request) => request.kind === "parse").length,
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
  vi.stubGlobal("Worker", FakeWorker);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.dataset.index === undefined ? 800 : 52;
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

describe("MarkdownReader", () => {
  it("renders plan.md: its title, callout, table, tree and checkboxes", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("plan.md", PLAN), "rendered")}
      />,
    );
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Plan: rate limiting on the public API",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("document", { name: "plan.md" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Ready for review/)).toBeInTheDocument();
    expect(screen.getByRole("table")).toHaveTextContent("Fixed window");
    expect(screen.getByText(/├── router\.ts/)).toBeInTheDocument();
    const boxes = screen.getAllByRole("checkbox");
    expect(
      boxes.map((box) => [box.matches(":checked"), box.matches(":disabled")]),
    ).toEqual([
      [true, true],
      [false, true],
    ]);
    expect(
      screen.getByText('<div onclick="steal()">Raw HTML stays text</div>'),
    ).toBeInTheDocument();
  });

  it("shows the frontmatter above the title, in its order, the commit cut to 7", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("plan.md", PLAN), "rendered")}
      />,
    );
    const frontmatter = await screen.findByLabelText("Frontmatter");
    expect(frontmatter).toHaveTextContent(
      "typeplanstatusreadydate2026-11-13branchalex/rate-limiting-on-the-publiccommit4f2a9c1",
    );
    expect(screen.getByText("4f2a9c1")).toHaveAttribute(
      "title",
      "4f2a9c1e7b3d5a8c0e6f1b2d9a7c4e3f5b8d0a61",
    );
  });

  it("shows task.md, which has no frontmatter, as text", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("task.md", TASK), "rendered")}
      />,
    );
    expect(await screen.findByText(/Add rate limiting/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Frontmatter")).not.toBeInTheDocument();
  });

  it("mounts only the blocks near the screen of a 3,000-line document", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("research.md", research(3000)), "rendered")}
      />,
    );
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getAllByText(/^Paragraph \d+/).length).toBeLessThan(40);
    expect(screen.queryByText(/^Paragraph 1400 /)).not.toBeInTheDocument();
  });

  it("parses a document once, whether it is reopened or its view changes", async () => {
    const { MarkdownReader } = await freshReader();
    const plan = documentOf("plan.md", PLAN);
    const { rerender, unmount } = render(
      <MarkdownReader {...readerProps(plan, "rendered")} />,
    );
    await screen.findByRole("heading", { level: 1 });
    rerender(<MarkdownReader {...readerProps(plan, "source")} />);
    expect(
      screen.getByRole("document", { name: "plan.md, source" }),
    ).toBeInTheDocument();
    rerender(<MarkdownReader {...readerProps(plan, "rendered")} />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    unmount();
    render(<MarkdownReader {...readerProps({ ...plan }, "rendered")} />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(parses()).toBe(1);
  });

  it("asks nothing of the engine for the source view", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("plan.md", PLAN), "source")}
      />,
    );
    expect(screen.getByText("type: plan")).toBeInTheDocument();
    expect(parses()).toBe(0);
  });

  it("shows the source of a document over 1 MiB, without parsing it", async () => {
    const { MarkdownReader } = await freshReader();
    const huge = `# Huge\n${"x".repeat(1_048_576)}`;
    render(
      <MarkdownReader
        {...readerProps(documentOf("huge.md", huge), "rendered")}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "This document is too large to render. Showing its source.",
    );
    expect(
      screen.getByRole("document", { name: "huge.md, source" }),
    ).toBeInTheDocument();
    expect(parses()).toBe(0);
  });

  it("shows the source when the engine fails", async () => {
    vi.stubGlobal("Worker", BrokenWorker);
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("plan.md", PLAN), "rendered")}
      />,
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "This document could not be rendered. Showing its source.",
    );
    expect(screen.getByText("type: plan")).toBeInTheDocument();
  });

  it("stays empty while the engine parses, then forgets a document it left", async () => {
    const { MarkdownReader } = await freshReader();
    const { rerender } = render(
      <MarkdownReader
        {...readerProps(documentOf("plan.md", PLAN), "rendered")}
      />,
    );
    expect(screen.queryByRole("document")).not.toBeInTheDocument();
    rerender(
      <MarkdownReader
        {...readerProps(documentOf("task.md", TASK), "rendered")}
      />,
    );
    expect(await screen.findByText(/Add rate limiting/)).toBeInTheDocument();
    await waitFor(() => {
      expect(parses()).toBe(2);
    });
    expect(screen.queryByText(/Ready for review/)).not.toBeInTheDocument();
  });

  it("shows a short commit as it is written", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(
          documentOf("notes.md", "---\ncommit: 4f2a9c1\n---\n# Notes\n"),
          "rendered",
        )}
      />,
    );
    expect(await screen.findByText("4f2a9c1")).not.toHaveAttribute("title");
  });

  it("drops the failure of a document it already left", async () => {
    vi.stubGlobal("Worker", BrokenWorker);
    const { MarkdownReader } = await freshReader();
    const { rerender } = render(
      <MarkdownReader
        {...readerProps(documentOf("plan.md", PLAN), "rendered")}
      />,
    );
    rerender(
      <MarkdownReader
        {...readerProps(documentOf("task.md", TASK), "rendered")}
      />,
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "This document could not be rendered.",
    );
    expect(screen.getByText(/Add rate limiting/)).toBeInTheDocument();
  });
});

const SNIPPET = `# Snippet

\`\`\`ts
export const limit = 100; // per minute
\`\`\`
`;

const CHANGE = `# Plan

### src/api/public/router.ts

The limiter mounts after auth.

\`\`\`diff
@@ -1,2 +1,2 @@
-const limit = 50;
+const limit = 100;
\`\`\`
`;

function colourAsks(): EngineRequest[] {
  return workers.flatMap((worker) =>
    worker.received.filter((request) => request.kind === "tokens"),
  );
}

function inked(): string[] {
  return screen
    .queryAllByText((_, element) => element?.hasAttribute("data-ink") === true)
    .map((token) => `${token.dataset.ink}:${token.textContent}`);
}

describe("MarkdownReader colours", () => {
  it("shows a code block's text, then its colours, asked once even when it mounts again", async () => {
    const { MarkdownReader } = await freshReader();
    const snippet = documentOf("snippet.md", SNIPPET);
    const { unmount } = render(
      <MarkdownReader {...readerProps(snippet, "rendered")} />,
    );
    expect(
      await screen.findByText("export const limit = 100; // per minute"),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(inked()).toEqual([
        "keyword:export const ",
        "number:100",
        "comment:// per minute",
      ]);
    });
    unmount();
    render(<MarkdownReader {...readerProps(snippet, "rendered")} />);
    await screen.findByRole("heading", { level: 1 });
    expect(inked()).toHaveLength(3);
    expect(colourAsks()).toEqual([
      expect.objectContaining({
        kind: "tokens",
        language: "typescript",
        code: "export const limit = 100; // per minute",
      }),
    ]);
  });

  it.each(["text", "", "diff"])(
    "colours the signed lines of a file tree in a %j fence, and keeps the tree",
    async (language) => {
      const { MarkdownReader } = await freshReader();
      const tree = `\`\`\`${language}\nsrc/\n├── kept.ts\n+   ├── added.ts\n-   └── removed.ts\n\`\`\``;
      render(
        <MarkdownReader
          {...readerProps(
            documentOf("plan.md", `# Plan\n\n${tree}\n`),
            "rendered",
          )}
        />,
      );
      await waitFor(() => {
        expect(inked()).toEqual([
          "added:+   ├── added.ts",
          "removed:-   └── removed.ts",
        ]);
      });
      expect(
        screen.getByText(
          (_, element) => element?.matches("[data-tree] pre") === true,
        ),
      ).toHaveTextContent("src/ ├── kept.ts + ├── added.ts - └── removed.ts");
    },
  );

  it("asks no colours for a file tree without a signed line", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(
          documentOf("plan.md", "```text\nsrc/\n└── kept.ts\n```\n"),
          "rendered",
        )}
      />,
    );
    expect(await screen.findByText(/kept\.ts/)).toBeInTheDocument();
    expect(colourAsks()).toEqual([]);
  });

  it("asks nothing for a code block far below the screen", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(
          documentOf("research.md", `${research(3000)}\n\n${SNIPPET}`),
          "rendered",
        )}
      />,
    );
    await screen.findByRole("heading", { level: 1 });
    await Promise.resolve();
    expect(colourAsks()).toEqual([]);
  });

  it("colours a change card's code by its file's language, signs aside", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("plan.md", CHANGE), "rendered")}
      />,
    );
    await screen.findByLabelText("Changes to src/api/public/router.ts");
    await waitFor(() => {
      expect(inked()).toEqual([
        "keyword:const ",
        "number:50",
        "keyword:const ",
        "number:100",
      ]);
    });
    expect(colourAsks()).toEqual([
      expect.objectContaining({
        language: "typescript",
        code: "const limit = 50;",
      }),
      expect.objectContaining({
        language: "typescript",
        code: "const limit = 100;",
      }),
    ]);
  });

  it("colours the old and the new lines of a change apart", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(
          documentOf(
            "plan.md",
            CHANGE.replace(
              "-const limit = 50;",
              "-/* const limit = 50;\n context;",
            ),
          ),
          "rendered",
        )}
      />,
    );
    await screen.findByLabelText("Changes to src/api/public/router.ts");
    await waitFor(() => {
      expect(inked()).toEqual([
        "comment:/* const limit = 50;",
        "keyword:const ",
        "number:100",
      ]);
    });
  });

  it("leaves a change card of a file of no known language as plain text", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(
          documentOf(
            "plan.md",
            CHANGE.replaceAll("src/api/public/router.ts", "deploy/limits.conf"),
          ),
          "rendered",
        )}
      />,
    );
    await screen.findByLabelText("Changes to deploy/limits.conf");
    await Promise.resolve();
    expect(inked()).toEqual([]);
    expect(colourAsks()).toEqual([]);
  });

  it("colours the source of a .md as Markdown", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("task.md", SNIPPET), "source")}
      />,
    );
    await waitFor(() => {
      expect(inked()).toContain("keyword:# Snippet");
    });
    expect(colourAsks()).toEqual([
      expect.objectContaining({ language: "markdown", code: SNIPPET }),
    ]);
  });
});

function commentsOn(
  exacts: readonly string[],
  onAnchored: ReaderComments["onAnchored"] = () => undefined,
): ReaderComments {
  return {
    threads: exacts.map((exact, index) => ({
      id: `t${index + 1}`,
      anchor: { unit: "block", exact, prefix: null, suffix: null },
    })),
    selected: null,
    unread: new Set(),
    draft: null,
    sent: null,
    onSelect: () => undefined,
    onAnchored,
    onPlaced: () => undefined,
    onCapture: null,
    onHost: () => undefined,
    outdated: false,
    onEnd: () => undefined,
    selectedOutdated: false,
  };
}

describe("MarkdownReader comments in the source", () => {
  it("parses a commented document in the source and counts its threads by line", async () => {
    const onAnchored = vi.fn<ReaderComments["onAnchored"]>();
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("plan.md", PLAN), "source")}
        comments={commentsOn(["100 requests per minute"], onAnchored)}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "1 comment on line 14" }),
    ).toBeInTheDocument();
    expect(parses()).toBe(1);
    await waitFor(() => {
      expect(onAnchored).toHaveBeenLastCalledWith(
        new Map([
          [
            "t1",
            expect.objectContaining({
              source: { line: 14, columns: [30, 53] },
            }),
          ],
        ]),
      );
    });
  });

  it("parses nothing in the source of a document with no thread", async () => {
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("plan.md", PLAN), "source")}
        comments={commentsOn([])}
      />,
    );
    expect(screen.getByText("type: plan")).toBeInTheDocument();
    expect(parses()).toBe(0);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each(["rendered", "source"] as const)(
    "keeps the threads of a document over 1 MiB as outdated at the end of its source, in the %s view",
    async (view) => {
      const onAnchored = vi.fn<ReaderComments["onAnchored"]>();
      const onEnd = vi.fn<ReaderComments["onEnd"]>();
      const { MarkdownReader } = await freshReader();
      const huge = `# Huge\n${"x".repeat(1_048_576)}`;
      render(
        <MarkdownReader
          {...readerProps(documentOf("huge.md", huge), view)}
          comments={{
            ...commentsOn(["Huge"], onAnchored),
            outdated: true,
            onEnd,
          }}
        />,
      );
      await waitFor(() => {
        expect(onAnchored).toHaveBeenLastCalledWith(new Map([["t1", null]]));
      });
      expect(
        screen.getByRole("document", { name: "huge.md, source" }),
      ).toHaveAttribute("data-source-comments");
      expect(onEnd).toHaveBeenCalledWith(expect.any(HTMLElement));
      expect(parses()).toBe(0);
    },
  );

  it.each([
    {
      selected: "t1",
      what: "scrolls",
      thread: "one of its threads",
      far: true,
    },
    {
      selected: "resolved",
      what: "does not scroll",
      thread: "resolved",
      far: false,
    },
  ])(
    "$what to the outdated threads at the end of a document over 1 MiB when the selected thread is $thread",
    async ({ selected, far }) => {
      vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(
        1_000_000,
      );
      HTMLElement.prototype.scrollTo = function (
        this: HTMLElement,
        options?: ScrollToOptions | number,
      ) {
        this.scrollTop = typeof options === "object" ? (options.top ?? 0) : 0;
        fireEvent.scroll(this);
      };
      const { MarkdownReader } = await freshReader();
      const huge = `# Huge\n${`${"x".repeat(499)}\n`.repeat(2200)}`;
      const document = documentOf("huge.md", huge);
      const comments = { ...commentsOn(["Huge"]), outdated: true };
      const { rerender } = render(
        <MarkdownReader
          {...readerProps(document, "source")}
          comments={comments}
        />,
      );
      const source = screen.getByRole("document", { name: "huge.md, source" });
      expect(source.scrollTop).toBe(0);

      rerender(
        <MarkdownReader
          {...readerProps(document, "source")}
          comments={{ ...comments, selected }}
        />,
      );

      expect(source.scrollTop > 0).toBe(far);
    },
  );

  it("keeps the threads as outdated in the source when the engine fails", async () => {
    vi.stubGlobal("Worker", BrokenWorker);
    const onAnchored = vi.fn<ReaderComments["onAnchored"]>();
    const onEnd = vi.fn<ReaderComments["onEnd"]>();
    const { MarkdownReader } = await freshReader();
    render(
      <MarkdownReader
        {...readerProps(documentOf("plan.md", PLAN), "rendered")}
        comments={{
          ...commentsOn(["100 requests per minute"], onAnchored),
          onEnd,
        }}
      />,
    );
    await waitFor(() => {
      expect(onAnchored).toHaveBeenLastCalledWith(new Map([["t1", null]]));
    });
    expect(onEnd).toHaveBeenCalledWith(expect.any(HTMLElement));
    expect(screen.getByRole("status")).toHaveTextContent(
      "This document could not be rendered. Showing its source.",
    );
    expect(
      screen.getByRole("document", { name: "plan.md, source" }),
    ).toHaveAttribute("data-source-comments");
  });
});
