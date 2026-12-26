import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { DiagramBlock } from "~/features/reader/components/mermaid/diagram-block";
import type { ColouredPart } from "~/features/reader/lib/engine/engine-protocol";
import type { Block } from "~/features/reader/lib/markdown/block";
import type {
  DiagramRequest,
  DiagramResult,
} from "~/features/reader/lib/mermaid/diagram-engine";
import { useDiagramFace } from "~/features/reader/stores/diagram-faces";

type Asked = DiagramRequest & { signal: AbortSignal };

const fake = vi.hoisted(() => ({
  asked: [] as Asked[],
  known: new Map<string, DiagramResult>(),
  answer: null as ((request: DiagramRequest) => DiagramResult) | null,
}));

vi.mock("~/features/reader/lib/mermaid/page-diagram-engine", () => ({
  diagramEngine: () => ({
    known: ({ source, theme }: DiagramRequest) =>
      fake.known.get(`${theme}\n${source}`) ?? null,
    lastOf: (source: string) =>
      [...fake.known].findLast(([key]) => key.endsWith(`\n${source}`))?.[1] ??
      null,
    draw: (request: DiagramRequest, signal: AbortSignal) => {
      fake.asked.push({ ...request, signal });
      const result = fake.answer?.(request) ?? null;
      if (result !== null) {
        fake.known.set(`${request.theme}\n${request.source}`, result);
      }
      return Promise.resolve(result);
    },
  }),
}));

const SOURCE = "flowchart LR\n  A --> B\n  B --> C";

class SilentWorker extends EventTarget {
  public postMessage(): void {}
  public terminate(): void {}
}

function drawingOf(id: string): DiagramResult {
  return {
    status: "drawn",
    svg: `<svg id="${id}" viewBox="0 0 40 20"><style>#${id} text{fill:red}</style><text>${id}</text></svg>`,
    id,
    width: 40,
    height: 20,
  };
}

function block(number = 3): Extract<Block, { kind: "diagram" }> {
  return {
    kind: "diagram",
    code: SOURCE,
    number,
    lines: [0, 5],
    height: 280,
    gap: 0,
    text: "",
    anchor: null,
    units: [],
  };
}

function partOf(index = 4): ColouredPart {
  return { fingerprint: "plan.md@1", target: { kind: "block", index } };
}

function show(number = 3, index = 4) {
  return render(
    <DiagramBlock block={block(number)} part={partOf(index)} name="plan.md" />,
  );
}

function failing(
  failure: Omit<Extract<DiagramResult, { status: "failed" }>, "status">,
) {
  fake.answer = () => ({ status: "failed", ...failure });
}

function sourceButton(scope: HTMLElement = document.body): HTMLElement {
  return within(scope).getByRole("button", { name: "Source" });
}

function boxes(): HTMLElement[] {
  return screen.getAllByText(
    (_content, element) => element?.hasAttribute("data-diagram") === true,
  );
}

function box(): HTMLElement {
  return screen.getByText(
    (_content, element) => element?.hasAttribute("data-diagram") === true,
  );
}

function lineOf(text: string): HTMLElement {
  return screen.getByText(
    (_content, element) =>
      element?.hasAttribute("data-diagram-line") === true &&
      element.textContent.endsWith(text),
  );
}

function drawnId(image: HTMLElement, id: RegExp): HTMLElement {
  return within(image).getByText(id);
}

async function settle(ms = 120) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", SilentWorker);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(192);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(152);
  fake.asked.length = 0;
  fake.known.clear();
  fake.answer = (request) => drawingOf(`vkd-${request.theme}`);
});

afterEach(() => {
  for (const index of [4, 5]) {
    const { result } = renderHook(() => useDiagramFace(partOf(index)));
    act(() => {
      result.current[1]("drawn");
    });
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.classList.remove("dark");
});

it("holds an empty box while nothing is drawn", () => {
  show();

  const figure = box();
  expect(figure).toHaveAttribute("data-diagram", "waiting");
  expect(figure).toHaveAttribute("aria-busy", "true");
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
});

it("asks for nothing until the reader has been still for 120 ms", async () => {
  show();

  await settle(119);
  expect(fake.asked).toEqual([]);

  await settle(1);
  expect(fake.asked).toEqual([
    expect.objectContaining({ source: SOURCE, theme: "light" }),
  ]);
});

it("asks for nothing once scrolled away before it was still", async () => {
  const { unmount } = show();

  await settle(60);
  unmount();
  await settle(200);

  expect(fake.asked).toEqual([]);
});

it("gives up its request when scrolled away while waiting its turn", async () => {
  fake.answer = null;
  const { unmount } = show();
  await settle();

  unmount();

  expect(fake.asked[0]?.signal.aborted).toBe(true);
});

it("inserts the drawing as an image named after its rank", async () => {
  show();
  await settle();

  const image = screen.getByRole("img", { name: "Diagram 3" });
  expect(box()).toHaveAttribute("data-diagram", "drawn");
  expect(drawnId(image, /^vkd-light./)).toBeInTheDocument();
});

it("shows a known drawing at once, with no request", () => {
  fake.known.set(`light\n${SOURCE}`, drawingOf("vkd9b"));

  show();

  expect(screen.getByRole("img", { name: "Diagram 3" })).toBeInTheDocument();
  expect(fake.asked).toEqual([]);
});

it("formats its rank like every number of the app", () => {
  fake.known.set(`light\n${SOURCE}`, drawingOf("vkd9b"));

  show(1200);

  expect(
    screen.getByRole("img", { name: "Diagram 1,200" }),
  ).toBeInTheDocument();
});

it("shows the numbered source and an alert when mermaid refuses the diagram", async () => {
  failing({ reason: "loads-url", line: 2, detail: null });
  show();
  await settle();

  expect(box()).toHaveAttribute("data-diagram", "invalid");
  expect(screen.getByRole("alert")).toHaveTextContent(
    "This diagram could not be drawn. Line 2: A diagram cannot load anything from a URL.",
  );
  expect(lineOf("A --> B")).toHaveAttribute("data-bad");
  expect(lineOf("B --> C")).not.toHaveAttribute("data-bad");
  expect(screen.getByText("2")).toHaveAttribute("aria-hidden", "true");
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
});

it("says on which line mermaid stopped, and what it found there as code", async () => {
  failing({
    reason: "syntax",
    line: 3,
    detail: { kind: "unexpected", text: "-- >" },
  });
  show();
  await settle();

  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent(
    /^This diagram could not be drawn\. Line 3: Unexpected -- >\.$/,
  );
  expect(
    within(alert).getByText("-- >", { selector: "code" }),
  ).toBeInTheDocument();
  expect(lineOf("B --> C")).toHaveAttribute("data-bad");
});

it.each([
  [{ kind: "ends-early" }, "Line 3: The diagram ends too early."],
  [{ kind: "line-ends-early" }, "Line 3: The line ends too early."],
  [{ kind: "unrecognised" }, "Line 3: Unrecognised text."],
  [
    { kind: "said", text: "Expecting token of type ':' but found `2`." },
    "Line 3: Expecting token of type ':' but found `2`.",
  ],
] as const)("says what mermaid found on the line: %o", async (detail, said) => {
  failing({ reason: "syntax", line: 3, detail });
  show();
  await settle();

  expect(screen.getByRole("alert")).toHaveTextContent(
    `This diagram could not be drawn. ${said}`,
  );
  expect(
    screen.queryByText((_content, element) => element?.tagName === "CODE"),
  ).not.toBeInTheDocument();
});

it("names a diagram type mermaid does not know as code, with no line", async () => {
  failing({
    reason: "syntax",
    line: null,
    detail: { kind: "unknown-type", type: "flowchat" },
  });
  show();
  await settle();

  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent(
    /^This diagram could not be drawn\. Unknown diagram type flowchat\.$/,
  );
  expect(
    within(alert).getByText("flowchat", { selector: "code" }),
  ).toBeInTheDocument();
});

it("says no line for an error that has none", async () => {
  failing({ reason: "syntax", line: null, detail: { kind: "empty" } });
  show();
  await settle();

  expect(screen.getByRole("alert")).toHaveTextContent(
    /^This diagram could not be drawn\. The diagram is empty\.$/,
  );
  expect(screen.getByRole("alert")).not.toHaveTextContent("Line");
});

it("says only that it could not be drawn when mermaid says nothing more", async () => {
  failing({ reason: "syntax", line: 2, detail: null });
  show();
  await settle();

  expect(screen.getByRole("alert")).toHaveTextContent(
    /^This diagram could not be drawn\.$/,
  );
  expect(lineOf("A --> B")).toHaveAttribute("data-bad");
});

it("offers no button on a diagram it could not draw", async () => {
  failing({
    reason: "syntax",
    line: 2,
    detail: { kind: "unexpected", text: ">" },
  });
  show();
  await settle();

  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("offers no button while nothing is drawn", () => {
  show();

  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("turns this diagram alone to its numbered source, and back", async () => {
  fake.known.set(`light\n${SOURCE}`, drawingOf("vkd9b"));
  show(1, 4);
  show(2, 5);
  const [first, second] = boxes() as [HTMLElement, HTMLElement];

  fireEvent.click(sourceButton(first));

  expect(sourceButton(first)).toHaveAttribute("aria-pressed", "true");
  expect(within(first).queryByRole("img")).not.toBeInTheDocument();
  expect(within(first).getByText("A --> B")).toBeInTheDocument();
  expect(first).toHaveAttribute("data-diagram", "source");
  expect(sourceButton(second)).toHaveAttribute("aria-pressed", "false");
  expect(
    within(second).getByRole("img", { name: "Diagram 2" }),
  ).toBeInTheDocument();

  fireEvent.click(sourceButton(first));

  expect(sourceButton(first)).toHaveAttribute("aria-pressed", "false");
  expect(
    within(first).getByRole("img", { name: "Diagram 1" }),
  ).toBeInTheDocument();
});

it("keeps showing the source once scrolled away and back", () => {
  fake.known.set(`light\n${SOURCE}`, drawingOf("vkd9b"));
  const { unmount } = show();
  fireEvent.click(sourceButton());
  unmount();

  show();

  expect(sourceButton()).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
});

it("draws again in the new theme, keeping the old drawing meanwhile", async () => {
  show();
  await settle();

  await act(async () => {
    document.documentElement.classList.add("dark");
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(drawnId(screen.getByRole("img"), /^vkd-light./)).toBeInTheDocument();

  await settle();
  expect(fake.asked.map((asked) => asked.theme)).toEqual(["light", "dark"]);
  expect(drawnId(screen.getByRole("img"), /^vkd-dark./)).toBeInTheDocument();
});

it("gives two copies of one drawing two ids", () => {
  fake.known.set(`light\n${SOURCE}`, drawingOf("vkd9b"));

  show(1);
  show(2);

  const [first, second] = screen
    .getAllByRole("img")
    .map((image) => drawnId(image, /^vkd9b./).textContent);
  expect(first).toMatch(/^vkd9b./);
  expect(second).toMatch(/^vkd9b./);
  expect(first).not.toBe(second);
});

function openButton(scope: HTMLElement = document.body): HTMLElement {
  return within(scope).getByRole("button", { name: "Open the diagram" });
}

function overlay(): HTMLElement {
  return screen.getByRole("dialog", { name: "Diagram 2 plan.md" });
}

function levelOf(dialog: HTMLElement): string {
  return within(dialog).getByText(
    (_content, element) => element?.hasAttribute("data-zoom-level") === true,
  ).textContent;
}

async function opened(open: () => void) {
  fake.known.set(`light\n${SOURCE}`, drawingOf("vkd9b"));
  show(2);
  await act(async () => {
    open();
    await vi.advanceTimersByTimeAsync(0);
  });
  return overlay();
}

it("opens the diagram large from its Open button", async () => {
  const dialog = await opened(() => {
    fireEvent.click(openButton());
  });

  expect(
    within(dialog).getByRole("heading", { name: "Diagram 2 plan.md" }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("img", { name: "Diagram 2" }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByText(
      (_content, element) =>
        element?.hasAttribute("data-diagram-overlay") === true,
    ),
  ).toHaveFocus();
  expect(levelOf(dialog)).toBe("200%");
});

it("opens the diagram large from a click on the drawing", async () => {
  const dialog = await opened(() => {
    fireEvent.click(
      within(box()).getByRole("button", { hidden: true, name: "" }),
    );
  });

  expect(dialog).toBeInTheDocument();
});

it("gives the copy in the overlay an id of its own", async () => {
  const dialog = await opened(() => {
    fireEvent.click(openButton());
  });

  const [inBlock, inOverlay] = [
    drawnId(within(box()).getByRole("img", { hidden: true }), /^vkd9b./)
      .textContent,
    drawnId(within(dialog).getByRole("img"), /^vkd9b./).textContent,
  ];
  expect(inBlock).not.toBe(inOverlay);
});

it("zooms out, in and back to fit from its header", async () => {
  const dialog = await opened(() => {
    fireEvent.click(openButton());
  });

  fireEvent.click(within(dialog).getByRole("button", { name: "Zoom in" }));
  expect(levelOf(dialog)).toBe("250%");
  fireEvent.click(within(dialog).getByRole("button", { name: "Zoom out" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Zoom out" }));
  expect(levelOf(dialog)).toBe("160%");
  fireEvent.click(within(dialog).getByRole("button", { name: "Fit" }));
  expect(levelOf(dialog)).toBe("200%");
});

it("turns the block to its source too, with nothing left to zoom", async () => {
  const dialog = await opened(() => {
    fireEvent.click(openButton());
  });

  fireEvent.click(sourceButton(dialog));

  expect(sourceButton(dialog)).toHaveAttribute("aria-pressed", "true");
  for (const name of ["Zoom out", "Zoom in", "Fit"]) {
    expect(within(dialog).getByRole("button", { name })).toBeDisabled();
  }
  expect(levelOf(dialog)).toBe("");
  expect(within(dialog).queryByRole("img")).not.toBeInTheDocument();
  expect(within(dialog).getByText("A --> B")).toBeInTheDocument();
  expect(box()).toHaveAttribute("data-diagram", "source");
});

it("closes on Esc and gives the focus back to Open", async () => {
  const dialog = await opened(() => {
    fireEvent.click(openButton());
  });

  fireEvent.keyDown(dialog, { key: "Escape" });
  await settle(200);

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(openButton()).toHaveFocus();
});

it("offers nothing to open on a diagram it could not draw", async () => {
  failing({ reason: "syntax", line: 2, detail: null });
  show();
  await settle();

  expect(
    screen.queryByRole("button", { hidden: true }),
  ).not.toBeInTheDocument();
});

function edited(code: string) {
  return (
    <DiagramBlock
      block={{ ...block(2), code }}
      part={partOf()}
      name="plan.md"
    />
  );
}

async function openedToEdit() {
  fake.known.set(`light\n${SOURCE}`, drawingOf("vkd9b"));
  const { rerender } = show(2);
  fireEvent.click(openButton());
  await settle(0);
  return rerender;
}

it("keeps the overlay on its last drawing while an edited source is drawn again", async () => {
  const rerender = await openedToEdit();
  fake.answer = () => drawingOf("vkd-edited");

  rerender(edited(`${SOURCE}\n  C --> D`));

  expect(box()).toHaveAttribute("data-diagram", "waiting");
  expect(
    drawnId(within(overlay()).getByRole("img"), /^vkd9b./),
  ).toBeInTheDocument();
  await settle();
  expect(
    drawnId(within(overlay()).getByRole("img"), /^vkd-edited./),
  ).toBeInTheDocument();
});

it("closes the overlay for good once an edit makes the diagram invalid", async () => {
  const rerender = await openedToEdit();
  failing({ reason: "syntax", line: 2, detail: null });

  rerender(edited(`${SOURCE}\n  C -->`));
  await settle();

  expect(box()).toHaveAttribute("data-diagram", "invalid");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  fake.answer = () => drawingOf("vkd-fixed");
  rerender(edited(`${SOURCE}\n  C --> E`));
  await settle();

  expect(box()).toHaveAttribute("data-diagram", "drawn");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
