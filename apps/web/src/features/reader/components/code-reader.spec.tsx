import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CodeReader } from "~/features/reader/components/code-reader";
import {
  type FindResult,
  FindProvider,
} from "~/features/reader/components/find/find-context";
import type { SourceComments } from "~/features/reader/lib/anchor/line-marks";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import type * as Parts from "~/features/reader/lib/find/parts";

const asked: EngineRequest[] = [];

const split = vi.hoisted(() => ({ calls: 0 }));

vi.mock("~/features/reader/lib/find/parts", async (original) => {
  const parts = await original<typeof Parts>();
  return {
    ...parts,
    sourceLines: (text: string) => {
      split.calls += 1;
      return parts.sourceLines(text);
    },
  };
});

class FakeWorker extends EventTarget {
  private readonly handle = createEngineHandler();

  public postMessage(request: EngineRequest): void {
    asked.push(request);
    void this.handle(request).then((reply) => {
      this.dispatchEvent(new MessageEvent("message", { data: reply.response }));
    });
  }

  public terminate(): void {
    return;
  }
}

async function freshCodeReader() {
  vi.resetModules();
  const fresh = await import("~/features/reader/components/code-reader");
  return fresh.CodeReader;
}

function colouredLines(): string[] {
  return screen
    .queryAllByText((_, element) => element?.hasAttribute("data-ink") === true)
    .map((token) => `${token.dataset.ink}:${token.textContent}`);
}

function typescriptLines(count: number): string {
  return Array.from(
    { length: count },
    (_, index) => `const line${index + 1} = ${index + 1};`,
  ).join("\n");
}

function documentOf(text: string, version = 1) {
  return {
    id: "t1/router.ts",
    name: "router.ts",
    path: "src/router.ts",
    text,
    fingerprint: `router.ts@${version}`,
  };
}

function scrollFollowsScrollTo(): void {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(
    100_000,
  );
  HTMLElement.prototype.scrollTo = function (
    this: HTMLElement,
    options?: ScrollToOptions | number,
  ) {
    this.scrollTop = typeof options === "object" ? (options.top ?? 0) : 0;
    fireEvent.scroll(this);
  };
}

beforeEach(() => {
  asked.length = 0;
  split.calls = 0;
  vi.stubGlobal("Worker", FakeWorker);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.dataset.index === undefined ? 400 : 20;
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

function highlightedText(): (string | null)[] {
  return screen
    .getAllByText(
      (_, element) => element?.hasAttribute("data-highlighted") === true,
    )
    .map((row) => row.textContent);
}

function numbered(count: number): string {
  return Array.from({ length: count }, (_, index) => `line ${index + 1}`).join(
    "\n",
  );
}

it("numbers each source line and keeps an empty line", () => {
  render(
    <CodeReader
      document={documentOf("export function createPublicRouter() {\n\n}\n")}
      language={null}
      lines={null}
    />,
  );
  expect(
    screen.getByRole("document", { name: "router.ts, source" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText("export function createPublicRouter() {"),
  ).toBeInTheDocument();
  expect(screen.getByText("​")).toBeInTheDocument();
  expect(screen.getByText("1")).toBeInTheDocument();
  expect(screen.getByText("3")).toBeInTheDocument();
  expect(screen.queryByText("4")).not.toBeInTheDocument();
});

it("mounts only the lines near the screen", () => {
  render(
    <CodeReader
      document={documentOf(numbered(5000))}
      language={null}
      lines={null}
    />,
  );
  expect(screen.getAllByText(/^line \d+$/).length).toBeLessThan(60);
  expect(screen.queryByText("line 200")).not.toBeInTheDocument();
});

it("estimates a long line as wrapped", () => {
  render(
    <CodeReader
      document={documentOf(`${"x".repeat(200)}\nshort`)}
      language={null}
      lines={null}
    />,
  );
  expect(screen.getByText("short")).toBeInTheDocument();
});

it("highlights the lines of the range, and only those", () => {
  render(
    <CodeReader
      document={documentOf(numbered(20))}
      language={null}
      lines={{ from: 3, to: 5 }}
    />,
  );
  expect(highlightedText()).toEqual(["3line 3", "4line 4", "5line 5"]);
});

it("opens three lines above the first highlighted line", () => {
  scrollFollowsScrollTo();
  render(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={{ from: 1200, to: 1201 }}
    />,
  );
  expect(
    screen.getByRole("document", { name: "router.ts, source" }).scrollTop,
  ).toBe(16 + 1196 * 20);
  expect(highlightedText()).toEqual(["1200line 1200", "1201line 1201"]);
});

it("splits the text once per text, however often it renders again", () => {
  const text = numbered(3000);
  const { rerender } = render(
    <CodeReader
      document={documentOf(text)}
      language={null}
      lines={{ from: 3, to: 4 }}
    />,
  );
  const first = split.calls;
  rerender(
    <CodeReader
      document={documentOf(text)}
      language={null}
      lines={{ from: 3, to: 4 }}
    />,
  );
  rerender(
    <CodeReader
      document={documentOf(text)}
      language={null}
      lines={{ from: 5, to: 6 }}
    />,
  );
  expect(split.calls).toBe(first);
  expect(highlightedText()).toEqual(["5line 5", "6line 6"]);
});

it("keeps the highlighted lines on screen when the file is rewritten", () => {
  scrollFollowsScrollTo();
  const lines = { from: 1200, to: 1201 };
  const { rerender } = render(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={lines}
    />,
  );
  rerender(
    <CodeReader
      document={documentOf(`${numbered(3000)}\n`, 2)}
      language={null}
      lines={lines}
    />,
  );
  expect(
    screen.getByRole("document", { name: "router.ts, source" }).scrollTop,
  ).toBe(16 + 1196 * 20);
  expect(highlightedText()).toEqual(["1200line 1200", "1201line 1201"]);
});

it("shows the text first, then the colours of the whole file asked once", async () => {
  const Reader = await freshCodeReader();
  const document = documentOf(
    "export const answer = 42; // the answer\nconst x = 1;\n",
  );
  const { rerender, unmount } = render(
    <Reader document={document} language="typescript" lines={null} />,
  );
  expect(
    screen.getByText("export const answer = 42; // the answer"),
  ).toBeInTheDocument();
  expect(colouredLines()).toEqual([]);
  await waitFor(() => {
    expect(colouredLines()).toEqual([
      "keyword:export const ",
      "number:42",
      "comment:// the answer",
      "keyword:const ",
      "number:1",
    ]);
  });
  rerender(<Reader document={document} language="typescript" lines={null} />);
  unmount();
  render(<Reader document={document} language="typescript" lines={null} />);
  expect(colouredLines()).toHaveLength(5);
  expect(asked).toEqual([
    {
      id: 1,
      kind: "tokens",
      language: "typescript",
      code: document.text,
    },
  ]);
});

it("colours only the lines mounted near the screen", async () => {
  const Reader = await freshCodeReader();
  render(
    <Reader
      document={documentOf(typescriptLines(3000))}
      language="ts"
      lines={null}
    />,
  );
  await waitFor(() => {
    expect(colouredLines().length).toBeGreaterThan(0);
  });
  const keywords = colouredLines().filter((token) =>
    token.startsWith("keyword"),
  );
  expect(keywords.length).toBeLessThan(60);
  expect(screen.queryByText("line2000")).not.toBeInTheDocument();
  expect(asked).toHaveLength(1);
});

it("leaves a file of no known language as plain text, asking nothing", async () => {
  const Reader = await freshCodeReader();
  render(
    <Reader
      document={documentOf("plain words")}
      language={null}
      lines={null}
    />,
  );
  render(
    <Reader
      document={documentOf("plain words", 2)}
      language="brainfuck"
      lines={null}
    />,
  );
  await Promise.resolve();
  expect(screen.getAllByText("plain words")).toHaveLength(2);
  expect(asked).toEqual([]);
});

it("leaves a file over the render limit without colours, asking nothing", async () => {
  const Reader = await freshCodeReader();
  render(
    <Reader
      document={documentOf(`const x = 1;\n${"a".repeat(1_048_576)}`)}
      language="typescript"
      lines={null}
    />,
  );
  await Promise.resolve();
  expect(screen.getByText("const x = 1;")).toBeInTheDocument();
  expect(asked).toEqual([]);
});

function sourceComments(
  overrides: Partial<SourceComments> = {},
): SourceComments {
  return {
    marks: [
      { id: "t1", line: 2, columns: null, exact: "line 2" },
      { id: "t2", line: 4, columns: null, exact: "line 4" },
      { id: "t3", line: 4, columns: null, exact: "4" },
    ],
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

function leads(): number {
  return screen.queryAllByText(
    (_, element) => element?.hasAttribute("data-line-lead") === true,
  ).length;
}

it("renders the same rows as before without comments", () => {
  render(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
    />,
  );
  const reader = screen.getByRole("document", { name: "router.ts, source" });
  expect(reader).not.toHaveAttribute("data-source-comments");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(leads()).toBe(0);
  const rows = screen.getAllByText(
    (_, element) => element?.hasAttribute("data-index") === true,
  );
  expect(rows.map((row) => row.textContent)).toEqual(
    Array.from({ length: 6 }, (_, index) => `${index + 1}line ${index + 1}`),
  );
  expect(rows[2]?.outerHTML).toMatchInlineSnapshot(
    `"<div data-index="2" class="absolute inset-x-0 top-(--row-top)" style="--row-top: 56px;"><div class="group/line relative flex pr-10 data-highlighted:bg-brand/9 data-highlighted:before:absolute data-highlighted:before:inset-y-0 data-highlighted:before:left-0 data-highlighted:before:w-0.5 data-highlighted:before:bg-brand"><span aria-hidden="true" class="w-14 shrink-0 pr-4 text-right text-muted-foreground/70 tabular-nums select-none group-data-highlighted/line:text-brand">3</span><span class="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap">line 3</span></div></div>"`,
  );
});

it("counts the threads of each commented line in the gutter", () => {
  render(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments()}
    />,
  );
  expect(
    screen.getByRole("document", { name: "router.ts, source" }),
  ).toHaveAttribute("data-source-comments", "");
  expect(
    screen.getByRole("button", { name: "1 comment on line 2" }),
  ).toHaveTextContent("1");
  expect(
    screen.getByRole("button", { name: "2 comments on line 4" }),
  ).toHaveAttribute("aria-expanded", "false");
  expect(screen.getAllByRole("button")).toHaveLength(2);
  expect(leads()).toBe(6);
});

it("keeps the gutter narrow when no thread is placed", () => {
  render(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments({ marks: [] })}
    />,
  );
  expect(leads()).toBe(0);
});

it("fills the counter of a line that holds an unread thread with the brand colour", () => {
  render(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments({ unread: new Set(["t3"]) })}
    />,
  );

  expect(
    screen.getByRole("button", { name: "2 comments on line 4, unread" }),
  ).toHaveAttribute("data-unread");
  expect(
    screen.getByRole("button", { name: "1 comment on line 2" }),
  ).not.toHaveAttribute("data-unread");
});

it("toggles the first thread of a line from its counter", () => {
  const onSelect = vi.fn<(threadId: string | null) => void>();
  const { rerender } = render(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments({ onSelect })}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "2 comments on line 4" }));
  expect(onSelect).toHaveBeenLastCalledWith("t2");

  rerender(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments({ onSelect, selected: "t3" })}
    />,
  );
  const counter = screen.getByRole("button", { name: "2 comments on line 4" });
  expect(counter).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(counter);
  expect(onSelect).toHaveBeenLastCalledWith(null);
});

it("publishes a host under the selected thread's line, then null once it closes", () => {
  const onHost = vi.fn<(under: HTMLElement | null) => void>();
  const { rerender } = render(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments({ onHost, selected: "t1" })}
    />,
  );
  const host = onHost.mock.lastCall?.[0] ?? null;
  expect(host).toHaveAttribute("data-comment-host", "");
  expect(host).toHaveAttribute("data-find-skip", "");
  expect(
    screen.getByText("line 2").compareDocumentPosition(host ?? document.body),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(
    screen.getByText("line 3").compareDocumentPosition(host ?? document.body),
  ).toBe(Node.DOCUMENT_POSITION_PRECEDING);

  rerender(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments({ onHost, selected: null })}
    />,
  );
  expect(onHost.mock.lastCall?.[0]).toBeNull();
});

it("ends the source with a host for the outdated threads", () => {
  const onEnd = vi.fn<(end: HTMLElement | null) => void>();
  render(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments({ onEnd, outdated: true })}
    />,
  );
  const end = onEnd.mock.lastCall?.[0] ?? null;
  expect(end).toHaveAttribute("data-comment-host", "");
  expect(
    screen.getByText("line 6").compareDocumentPosition(end ?? document.body),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

it("finds the same occurrences with comments, counters and hosts aside", async () => {
  const report = vi.fn<(result: FindResult) => void>();
  render(
    <FindProvider
      value={{
        active: true,
        query: "line",
        move: { count: 0, step: 1 },
        report,
        close: () => undefined,
      }}
    >
      <CodeReader
        document={documentOf(numbered(6))}
        language={null}
        lines={null}
        comments={sourceComments({ selected: "t1", outdated: true })}
      />
    </FindProvider>,
  );
  await waitFor(() => {
    expect(report).toHaveBeenLastCalledWith(
      expect.objectContaining({ total: 6, pending: false }),
    );
  });
});

function farComments(overrides: Partial<SourceComments> = {}): SourceComments {
  return sourceComments({
    marks: [
      { id: "near", line: 10, columns: null, exact: "line 10" },
      { id: "below", line: 40, columns: null, exact: "line 40" },
      { id: "far", line: 1200, columns: [0, 4], exact: "line" },
      { id: "farther", line: 2400, columns: null, exact: "line 2400" },
    ],
    ...overrides,
  });
}

function sourceScroll(): number {
  return screen.getByRole("document", { name: "router.ts, source" }).scrollTop;
}

it("marks the text of each line with its number once it has comments", () => {
  render(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments()}
    />,
  );
  expect(screen.getByText("line 4")).toHaveAttribute("data-line", "4");
});

it("brings the selected thread's line on screen when it opens with the source", () => {
  scrollFollowsScrollTo();
  render(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments({ selected: "far" })}
    />,
  );
  expect(screen.getByText("line 1200")).toBeInTheDocument();
});

it("brings the line of a newly selected thread on screen when it is not mounted", () => {
  scrollFollowsScrollTo();
  const { rerender } = render(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments()}
    />,
  );
  expect(screen.queryByText("line 2400")).not.toBeInTheDocument();

  rerender(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments({ selected: "farther" })}
    />,
  );
  expect(screen.getByText("line 2400")).toBeInTheDocument();
});

it("stays in place when the selected thread's line is already mounted", () => {
  scrollFollowsScrollTo();
  const onSelect = vi.fn<(threadId: string | null) => void>();
  const { rerender } = render(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments({ onSelect })}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "1 comment on line 10" }));
  expect(onSelect).toHaveBeenLastCalledWith("near");

  rerender(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments({ onSelect, selected: "near" })}
    />,
  );
  expect(sourceScroll()).toBe(0);
});

it("keeps the highlighted lines of the address before the selected thread", () => {
  scrollFollowsScrollTo();
  render(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={{ from: 100, to: 101 }}
      comments={farComments({ selected: "far" })}
    />,
  );
  expect(sourceScroll()).toBe(16 + 96 * 20);
  expect(screen.queryByText("line 1200")).not.toBeInTheDocument();
});

it("brings a mounted line below the viewport on screen when its thread is selected", () => {
  scrollFollowsScrollTo();
  const { rerender } = render(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments()}
    />,
  );
  expect(screen.getByText("line 40")).toBeInTheDocument();
  expect(sourceScroll()).toBe(0);

  rerender(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments({ selected: "below" })}
    />,
  );
  expect(sourceScroll()).toBe(16 + 39 * 20 + 10 - 200);
});

it("stays in place when the selected thread closes", () => {
  scrollFollowsScrollTo();
  const { rerender } = render(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments({ selected: "farther" })}
    />,
  );
  const opened = sourceScroll();
  expect(opened).toBeGreaterThan(0);

  rerender(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments()}
    />,
  );
  expect(sourceScroll()).toBe(opened);
});

it("brings the outdated threads at the end on screen when one is selected", () => {
  scrollFollowsScrollTo();
  const onEnd = vi.fn<(end: HTMLElement | null) => void>();
  const { rerender } = render(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments({ outdated: true, onEnd })}
    />,
  );
  expect(onEnd.mock.lastCall?.[0] ?? null).toBeNull();

  rerender(
    <CodeReader
      document={documentOf(numbered(3000))}
      language={null}
      lines={null}
      comments={farComments({ outdated: true, onEnd, selectedOutdated: true })}
    />,
  );
  expect(onEnd.mock.lastCall?.[0]).toHaveAttribute("data-comment-host", "");
  expect(sourceScroll()).toBeGreaterThan(0);
});

it("stays in place when the outdated threads at the end are already on screen", () => {
  scrollFollowsScrollTo();
  const { rerender } = render(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments({ outdated: true })}
    />,
  );

  rerender(
    <CodeReader
      document={documentOf(numbered(6))}
      language={null}
      lines={null}
      comments={sourceComments({ outdated: true, selectedOutdated: true })}
    />,
  );
  expect(sourceScroll()).toBe(0);
});
