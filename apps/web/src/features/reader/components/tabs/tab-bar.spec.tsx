import type { DocumentKind } from "@repo/sdk";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import type { ChoiceVariant } from "~/api/variant.queries";
import { TooltipProvider } from "~/components/ui/tooltip";
import { TabBar } from "~/features/reader/components/tabs/tab-bar";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

const OPEN = `tabs=${encodeURIComponent(JSON.stringify(["docs/plan.md", "src/router.ts"]))}&doc=docs%2Fplan.md&at=rollout`;

const capture = vi.fn<(pointerId: number) => void>();

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.setPointerCapture = capture;
});

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, "setPointerCapture");
  capture.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NAMES = ["plan.md", "router.ts"];

const NONE_UNREAD: ReadonlyMap<string, number> = new Map();

const KINDS: ReadonlyMap<string, DocumentKind> = new Map([
  ["docs/plan.md", "markdown"],
]);

function laidOut(element: HTMLElement): DOMRect {
  if (element.dataset.slot === "tab-strip") return new DOMRect(0, 0, 300, 36);
  if (!element.hasAttribute("data-tab")) return new DOMRect();
  return new DOMRect(NAMES.indexOf(element.textContent) * 100, 4, 100, 28);
}

function placed(element: HTMLElement): DOMRect {
  if (element.dataset.slot === "tab-strip") return new DOMRect(0, 0, 200, 36);
  if (element.hasAttribute("data-shown")) return new DOMRect(250, 4, 80, 28);
  return new DOMRect(0, 0, 0, 0);
}

async function bar(
  doc: string | null,
  {
    unreadComments = NONE_UNREAD,
    tabs = ["docs/plan.md", "src/router.ts"],
    kinds = KINDS,
    variants = [],
  }: {
    unreadComments?: ReadonlyMap<string, number>;
    tabs?: string[];
    kinds?: ReadonlyMap<string, DocumentKind>;
    variants?: readonly ChoiceVariant[];
  } = {},
) {
  const onClose = vi.fn<(path: string) => void>();
  const onMove = vi.fn<(path: string, index: number) => void>();
  const onOpenFullPage = vi.fn<(path: string) => void>();
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <TooltipProvider>
          <TabBar
            tabs={tabs}
            doc={doc}
            kinds={kinds}
            unreadComments={unreadComments}
            variants={variants}
            onClose={onClose}
            onMove={onMove}
            onOpenFullPage={onOpenFullPage}
          />
        </TooltipProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: [`/?${OPEN}`] }),
  });
  const { unmount } = render(<RouterProvider router={router} />);
  await screen.findByRole("tablist", { name: "Open files" });
  return { onClose, onMove, onOpenFullPage, router, unmount };
}

it("dots the tab of a document with unread comments, in the close button's spot until hovered", async () => {
  await bar("docs/plan.md", {
    unreadComments: new Map([["docs/plan.md", 2]]),
  });

  const dots = screen.getAllByRole("img", { name: "Unread comments" });
  expect(dots).toHaveLength(1);
  expect(dots[0]).toHaveClass("bg-brand", "group-hover/tab:opacity-0");
  expect(screen.getByLabelText("Close plan.md")).toHaveClass(
    "opacity-0",
    "group-hover/tab:opacity-100",
  );
});

it("marks each tab with the icon of its document kind, and a file outside the task folder by its name", async () => {
  await bar(null, {
    tabs: ["docs/shot.png", "docs/spec.pdf", "docs/build.bin", "src/router.ts"],
    kinds: new Map([
      ["docs/shot.png", "image"],
      ["docs/spec.pdf", "pdf"],
      ["docs/build.bin", "other-file"],
    ]),
  });

  expect(screen.getAllByRole("tab").map((tab) => tab.innerHTML)).toEqual([
    expect.stringContaining("lucide-file-image"),
    expect.stringContaining("lucide-file-type"),
    expect.stringMatching(/lucide-file[\s"]/),
    expect.stringContaining("lucide-file-code"),
  ]);
});

it("names each tab by its file, and marks the one on display", async () => {
  await bar("src/router.ts");

  const tabs = screen.getAllByRole("tab");
  expect(tabs.map((tab) => tab.textContent)).toEqual(["plan.md", "router.ts"]);
  expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual([
    "false",
    "true",
  ]);
});

it("names the changes of a step without a variant, and a document of a variant by its file and its variant, dotted with its rank colour", async () => {
  const step = ".verdikt/runs/ship-1/pick";
  const variant: Pick<
    ChoiceVariant,
    | "kind"
    | "agent"
    | "durationMs"
    | "score"
    | "why"
    | "flow"
    | "stepCount"
    | "ruledOut"
  > = {
    kind: "skill",
    agent: "claude",
    flow: null,
    stepCount: null,
    durationMs: null,
    score: null,
    why: [],
    ruledOut: null,
  };
  await bar(null, {
    tabs: [`${step}/careful/`, `${step}/terse/plan.md`, `${step}/gone/plan.md`],
    variants: [
      { ...variant, label: "careful", rank: 2, dir: `${step}/careful` },
      { ...variant, label: "terse", rank: 1, dir: `${step}/terse` },
    ],
  });

  const tabs = screen.getAllByRole("tab");
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    "Changes",
    "plan.md · terse",
    "plan.md · gone",
  ]);
  expect(tabs.map((tab) => tab.innerHTML)).toEqual([
    expect.stringContaining("lucide-file-diff"),
    expect.stringContaining("bg-variant-1"),
    expect.not.stringContaining("variant-dot"),
  ]);
});

it("closes a tab from its cross", async () => {
  const { onClose } = await bar("docs/plan.md");

  fireEvent.click(screen.getByLabelText("Close router.ts"));

  expect(onClose).toHaveBeenCalledWith("src/router.ts");
});

it("gives the strip only tabs: each cross is for the pointer, out of the tab order", async () => {
  await bar("docs/plan.md");
  const strip = screen.getByRole("tablist", { name: "Open files" });

  expect(within(strip).queryAllByRole("button")).toEqual([]);
  expect(
    within(strip)
      .getAllByRole("button", { hidden: true })
      .map((cross) => cross.getAttribute("tabindex")),
  ).toEqual(["-1", "-1"]);
});

it("closes the focused tab on Delete, and on no other key", async () => {
  const { onClose } = await bar("docs/plan.md");
  const tab = screen.getByRole("tab", { name: "router.ts" });

  expect(tab).toHaveAttribute("aria-keyshortcuts", "Delete");
  fireEvent.keyDown(tab, { key: "Backspace" });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(tab, { key: "Delete" });

  expect(onClose).toHaveBeenCalledWith("src/router.ts");
});

it("closes a tab on a middle click, and on no other button", async () => {
  const { onClose } = await bar("docs/plan.md");
  const tab = screen.getByRole("tab", { name: "plan.md" });

  fireEvent(tab, new MouseEvent("auxclick", { bubbles: true, button: 2 }));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent(tab, new MouseEvent("auxclick", { bubbles: true, button: 1 }));

  expect(onClose).toHaveBeenCalledWith("docs/plan.md");
});

it("shows a tab by a link that keeps the other tabs", async () => {
  const { router } = await bar("docs/plan.md");

  fireEvent.click(screen.getByRole("tab", { name: "router.ts" }));

  await vi.waitFor(() => {
    expect(router.state.location.search).toEqual({
      tabs: ["docs/plan.md", "src/router.ts"],
      doc: "src/router.ts",
    });
  });
});

it("scrolls the tab on display into view when the bar is too narrow for it", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return placed(this);
    },
  );

  await bar("src/router.ts");

  expect(screen.getByRole("tablist", { name: "Open files" }).scrollLeft).toBe(
    146,
  );
});

it("names ⌘W on the cross of the tab on display only", async () => {
  await bar("docs/plan.md");

  act(() => {
    screen.getByLabelText("Close plan.md").focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(/^Close tab⌘W$/);
});

describe("the tab menu", () => {
  it("opens a tab full page, or closes it", async () => {
    const { onOpenFullPage, onClose } = await bar("docs/plan.md");

    fireEvent.contextMenu(screen.getByRole("tab", { name: "router.ts" }));
    const menu = await screen.findByRole("menu");
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Open full page", "Close⌘W"]);
    expect(menu).toBeInTheDocument();
    expect(
      within(screen.getByRole("menuitem", { name: /^Close/ })).getByText("⌘W"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Open full page" }));

    expect(onOpenFullPage).toHaveBeenCalledWith("src/router.ts");
    fireEvent.contextMenu(screen.getByRole("tab", { name: "plan.md" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Close/ }));
    expect(onClose).toHaveBeenCalledWith("docs/plan.md");
  });
});

function lift(name: string, to: { x: number; y: number }): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return laidOut(this);
    },
  );
  fireEvent.pointerDown(screen.getByRole("tab", { name }), {
    button: 0,
    clientX: 50,
    clientY: 18,
  });
  fireEvent.pointerMove(window, { clientX: to.x, clientY: to.y });
}

describe("dragging a tab", () => {
  it("moves a tab where it is dropped, after a lift of 5 px", async () => {
    const { onMove } = await bar("docs/plan.md");

    lift("plan.md", { x: 53, y: 18 });
    expect(screen.getAllByText("plan.md")).toHaveLength(1);
    fireEvent.pointerMove(window, { clientX: 180, clientY: 18 });
    expect(screen.getAllByText("plan.md")).toHaveLength(2);
    fireEvent.pointerUp(window);

    expect(onMove).toHaveBeenCalledExactlyOnceWith("docs/plan.md", 2);
    expect(screen.getAllByText("plan.md")).toHaveLength(1);
  });

  it("swallows the click that ends a drag", async () => {
    const { router } = await bar("docs/plan.md");

    lift("router.ts", { x: 20, y: 18 });
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole("tab", { name: "router.ts" }));

    expect(router.state.location.search).toMatchObject({
      doc: "docs/plan.md",
    });
  });

  it("changes nothing when the tab is dropped where it was", async () => {
    const { onMove } = await bar("docs/plan.md");

    lift("plan.md", { x: 60, y: 18 });
    fireEvent.pointerUp(window);

    expect(onMove).not.toHaveBeenCalled();
  });

  it("changes nothing when the tab is dropped outside the bar", async () => {
    const { onMove } = await bar("docs/plan.md");

    lift("plan.md", { x: 180, y: 200 });
    fireEvent.pointerUp(window);

    expect(onMove).not.toHaveBeenCalled();
  });

  it("cancels on Esc, and keeps Esc from anything else", async () => {
    const { onMove } = await bar("docs/plan.md");

    lift("plan.md", { x: 180, y: 18 });
    const handled = !fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window);

    expect(handled).toBe(true);
    expect(onMove).not.toHaveBeenCalled();
    expect(screen.getAllByText("plan.md")).toHaveLength(1);
  });

  it("lets Esc through before the tab is lifted", async () => {
    const { onMove } = await bar("docs/plan.md");

    lift("plan.md", { x: 51, y: 18 });

    expect(fireEvent.keyDown(window, { key: "Escape" })).toBe(true);
    fireEvent.pointerMove(window, { clientX: 180, clientY: 18 });
    fireEvent.pointerUp(window);
    expect(onMove).not.toHaveBeenCalled();
  });

  it("keeps the browser from dragging the tab's link away", async () => {
    await bar("docs/plan.md");

    expect(screen.getByRole("tab", { name: "plan.md" })).toHaveAttribute(
      "draggable",
      "false",
    );
  });

  it("captures the pointer once the tab is lifted, not before", async () => {
    await bar("docs/plan.md");

    lift("plan.md", { x: 52, y: 18 });
    expect(capture).not.toHaveBeenCalled();
    fireEvent.pointerMove(window, { clientX: 180, clientY: 18 });

    expect(capture).toHaveBeenCalledOnce();
  });

  it("cancels when the pointer is cancelled", async () => {
    const { onMove } = await bar("docs/plan.md");

    lift("plan.md", { x: 180, y: 18 });
    fireEvent.pointerCancel(window);
    fireEvent.pointerUp(window);

    expect(onMove).not.toHaveBeenCalled();
    expect(screen.getAllByText("plan.md")).toHaveLength(1);
  });

  it("cancels when the tab loses the pointer", async () => {
    const { onMove } = await bar("docs/plan.md");

    lift("plan.md", { x: 180, y: 18 });
    fireEvent(
      screen.getByRole("tab", { name: "plan.md" }),
      new Event("lostpointercapture"),
    );
    fireEvent.pointerUp(window);

    expect(onMove).not.toHaveBeenCalled();
    expect(screen.getAllByText("plan.md")).toHaveLength(1);
  });

  it("stops following the pointer and the keys once the bar is gone", async () => {
    const { onMove, unmount } = await bar("docs/plan.md");

    lift("plan.md", { x: 180, y: 18 });
    unmount();
    fireEvent.pointerUp(window);

    expect(onMove).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(window, { key: "Escape" })).toBe(true);
  });

  it("follows the left button only", async () => {
    const { onMove } = await bar("docs/plan.md");

    fireEvent.pointerDown(screen.getByRole("tab", { name: "plan.md" }), {
      button: 2,
    });
    fireEvent.pointerMove(window, { clientX: 180, clientY: 18 });
    fireEvent.pointerUp(window);

    expect(onMove).not.toHaveBeenCalled();
  });
});
