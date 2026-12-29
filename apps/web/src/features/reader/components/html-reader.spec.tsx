import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  type FindState,
  FindProvider,
} from "~/features/reader/components/find/find-context";
import { HtmlReader } from "~/features/reader/components/html-reader";
import { withFrameAgent } from "~/features/reader/lib/html/frame-document";
import { ACTUAL_SIZE } from "~/features/reader/lib/html/page-zoom";
import { documentZoom } from "~/features/reader/stores/document-zoom";
import { htmlScroll } from "~/features/reader/stores/html-scroll";
import {
  enterTask,
  readerKeyOf,
  rememberPanel,
  rememberReadingScroll,
} from "~/lib/task-panels";

vi.mock("~/lib/host", () => ({
  documentFrameUrl: "verdikt-document://frame/",
}));

const HTML = "<h1>Rate limits</h1>";

const CLOSED = { active: false };

function frameWindow(): Window {
  const frame = screen.getByTitle("page.html");
  if (!(frame instanceof HTMLIFrameElement) || frame.contentWindow === null) {
    throw new Error("no frame");
  }
  return frame.contentWindow;
}

function say(source: Window | null, data: unknown): void {
  window.dispatchEvent(new MessageEvent("message", { data, source }));
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("embeds the frame on its own scheme, without any right of its own", () => {
  render(
    <HtmlReader
      title="page.html"
      tabKey="task:page.html"
      html={HTML}
      fingerprint="a"
      shown
      live
    />,
  );

  const frame = screen.getByTitle("page.html");
  expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
  expect(frame).toHaveAttribute("src", "verdikt-document://frame/");
});

it("sends the document once the frame is ready, and only once", () => {
  render(
    <HtmlReader
      title="page.html"
      tabKey="task:page.html"
      html={HTML}
      fingerprint="a"
      shown
      live
    />,
  );
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");

  say(target, { type: "ready" });
  say(target, { type: "ready" });

  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith(
    { type: "document", html: withFrameAgent(HTML) },
    "*",
  );
});

it("sends nothing before the frame is ready", () => {
  render(
    <HtmlReader
      title="page.html"
      tabKey="task:page.html"
      html={HTML}
      fingerprint="a"
      shown
      live
    />,
  );
  const post = vi.spyOn(frameWindow(), "postMessage");

  say(frameWindow(), { type: "other" });
  say(frameWindow(), "ready");

  expect(post).not.toHaveBeenCalled();
});

it("ignores a ready from any other window", () => {
  render(
    <HtmlReader
      title="page.html"
      tabKey="task:page.html"
      html={HTML}
      fingerprint="a"
      shown
      live
    />,
  );
  const post = vi.spyOn(frameWindow(), "postMessage");

  say(window, { type: "ready" });
  say(null, { type: "ready" });

  expect(post).not.toHaveBeenCalled();
});

it("mounts a new frame, and sends again, when the file changes", () => {
  const { rerender } = render(
    <HtmlReader
      title="page.html"
      tabKey="task:page.html"
      html={HTML}
      fingerprint="a"
      shown
      live
    />,
  );
  const first = screen.getByTitle("page.html");

  rerender(
    <HtmlReader
      title="page.html"
      tabKey="task:page.html"
      html="<p>New</p>"
      fingerprint="b"
      shown
      live
    />,
  );
  const second = screen.getByTitle("page.html");
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");
  say(target, { type: "ready" });

  expect(second).not.toBe(first);
  expect(post).toHaveBeenCalledWith(
    { type: "document", html: withFrameAgent("<p>New</p>") },
    "*",
  );
});

function finding(state: Partial<FindState>): FindState {
  return {
    active: true,
    query: "redis",
    move: { count: 0, step: 1 },
    report: vi.fn(),
    close: vi.fn(),
    ...state,
  };
}

function renderFinding(state: FindState) {
  return render(
    <FindProvider value={state}>
      <HtmlReader
        title="page.html"
        tabKey="task:page.html"
        html={HTML}
        fingerprint="a"
        shown
        live
      />
    </FindProvider>,
  );
}

it("sends the query to the frame once it has loaded, then each move", () => {
  const state = finding({});
  const view = renderFinding(state);
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");
  say(target, { type: "ready" });
  say(target, { type: "loaded" });

  expect(post).toHaveBeenLastCalledWith(
    { type: "find", query: "redis", move: 0 },
    "*",
  );

  view.rerender(
    <FindProvider value={{ ...state, move: { count: 1, step: -1 } }}>
      <HtmlReader
        title="page.html"
        tabKey="task:page.html"
        html={HTML}
        fingerprint="a"
        shown
        live
      />
    </FindProvider>,
  );

  expect(post).toHaveBeenLastCalledWith(
    { type: "find", query: "redis", move: -1 },
    "*",
  );
});

it("reports what the frame found, and ignores another window", () => {
  const state = finding({});
  renderFinding(state);
  const target = frameWindow();

  say(window, { type: "found", total: 9, current: 2 });
  expect(state.report).not.toHaveBeenCalledWith(
    expect.objectContaining({ total: 9 }),
  );
  say(target, { type: "found", total: 9, current: 2 });

  expect(state.report).toHaveBeenCalledWith({
    current: 2,
    total: 9,
    pending: false,
  });
});

it("closes the bar on Escape from the frame, and otherwise lets the page see Escape", () => {
  const state = finding({});
  const view = renderFinding(state);
  const target = frameWindow();
  say(target, { type: "key", key: "Escape" });
  expect(state.close).toHaveBeenCalledTimes(1);

  const seen = vi.fn();
  document.addEventListener("keydown", seen);
  const closed = finding({ active: false });
  view.rerender(
    <FindProvider value={closed}>
      <HtmlReader
        title="page.html"
        tabKey="task:page.html"
        html={HTML}
        fingerprint="a"
        shown
        live
      />
    </FindProvider>,
  );
  say(target, { type: "key", key: "Escape" });
  document.removeEventListener("keydown", seen);

  expect(closed.close).not.toHaveBeenCalled();
  expect(seen).toHaveBeenCalledTimes(1);
});

function inTab(
  shown: boolean,
  {
    live = true,
    fingerprint = "a",
    ...state
  }: FindState & { live?: boolean; fingerprint?: string },
) {
  return (
    <FindProvider value={state}>
      <Activity mode={shown ? "visible" : "hidden"}>
        <HtmlReader
          title="page.html"
          tabKey="task:page.html"
          html={HTML}
          fingerprint={fingerprint}
          shown={shown}
          live={live}
        />
      </Activity>
    </FindProvider>
  );
}

function load(target: Window): void {
  say(target, { type: "ready" });
  say(target, { type: "loaded" });
}

it("keeps its frame while its tab is hidden, and sends it nothing again when it is shown again", () => {
  const view = render(inTab(true, finding(CLOSED)));
  const first = screen.getByTitle("page.html");
  const target = frameWindow();
  load(target);
  const post = vi.spyOn(target, "postMessage");

  view.rerender(inTab(false, finding(CLOSED)));
  expect(screen.getByTitle("page.html")).toBe(first);

  view.rerender(inTab(true, finding(CLOSED)));
  say(target, { type: "ready" });

  expect(screen.getByTitle("page.html")).toBe(first);
  expect(post).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: "document" }),
    "*",
  );
});

it("draws no frame for a tab that was never shown", () => {
  render(inTab(false, finding(CLOSED)));

  expect(screen.queryByTitle("page.html")).not.toBeInTheDocument();
});

it("draws a page hidden before it had loaded again, since what it said while hidden is lost", () => {
  const view = render(inTab(true, finding(CLOSED)));
  const first = screen.getByTitle("page.html");
  say(frameWindow(), { type: "ready" });

  view.rerender(inTab(false, finding(CLOSED)));
  expect(screen.queryByTitle("page.html")).not.toBeInTheDocument();

  view.rerender(inTab(true, finding(CLOSED)));
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");
  say(target, { type: "ready" });

  expect(screen.getByTitle("page.html")).not.toBe(first);
  expect(post).toHaveBeenCalledWith(
    { type: "document", html: withFrameAgent(HTML) },
    "*",
  );
});

it("drops the frame of a hidden tab whose file changed, and draws a fresh one when it is shown again", () => {
  const view = render(inTab(true, finding(CLOSED)));
  const first = screen.getByTitle("page.html");
  load(frameWindow());
  view.rerender(inTab(false, finding(CLOSED)));

  view.rerender(inTab(false, { ...finding(CLOSED), fingerprint: "b" }));
  expect(screen.queryByTitle("page.html")).not.toBeInTheDocument();
  view.rerender(inTab(false, finding(CLOSED)));
  expect(screen.queryByTitle("page.html")).not.toBeInTheDocument();

  view.rerender(inTab(true, finding(CLOSED)));
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");
  say(target, { type: "ready" });

  expect(screen.getByTitle("page.html")).not.toBe(first);
  expect(post).toHaveBeenCalledWith(
    { type: "document", html: withFrameAgent(HTML) },
    "*",
  );
});

it("finds in the frame after the tab was hidden and shown again", () => {
  const view = render(inTab(true, finding(CLOSED)));
  const target = frameWindow();
  load(target);
  view.rerender(inTab(false, finding(CLOSED)));
  view.rerender(inTab(true, finding(CLOSED)));
  const post = vi.spyOn(target, "postMessage");

  view.rerender(inTab(true, finding({ query: "redis" })));

  expect(post).toHaveBeenLastCalledWith(
    { type: "find", query: "redis", move: 0 },
    "*",
  );
});

it("searches nothing again when its tab is shown again with the bar open, so the page stays where it was", () => {
  const view = render(inTab(true, finding({})));
  const target = frameWindow();
  load(target);
  say(target, { type: "found", total: 1, current: 1 });
  const post = vi.spyOn(target, "postMessage");

  view.rerender(inTab(false, finding(CLOSED)));
  view.rerender(inTab(true, finding({})));

  expect(post).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: "find" }),
    "*",
  );
});

it("searches again when its tab was hidden before the page had answered", () => {
  const view = render(inTab(true, finding({})));
  const target = frameWindow();
  load(target);
  const post = vi.spyOn(target, "postMessage");

  view.rerender(inTab(false, finding({})));
  view.rerender(inTab(true, finding({})));

  expect(post).toHaveBeenCalledWith(
    { type: "find", query: "redis", move: 0 },
    "*",
  );
});

it("draws again a page that loaded itself again, once its tab comes back", () => {
  const view = render(inTab(true, finding(CLOSED)));
  const first = screen.getByTitle("page.html");
  load(frameWindow());
  say(frameWindow(), { type: "ready" });

  view.rerender(inTab(false, finding(CLOSED)));
  view.rerender(inTab(true, finding(CLOSED)));

  expect(screen.getByTitle("page.html")).not.toBe(first);
});

it("drops a page that loads itself again behind another tab", () => {
  const view = render(inTab(true, finding(CLOSED)));
  load(frameWindow());
  view.rerender(inTab(false, finding(CLOSED)));

  fireEvent.load(screen.getByTitle("page.html"));

  expect(screen.queryByTitle("page.html")).not.toBeInTheDocument();
});

it("sends the document where the reader was, for the same file, and keeps its numbers sane", () => {
  const view = render(inTab(true, finding({ active: false })));
  const before = frameWindow();
  say(before, { type: "ready" });
  say(before, { type: "scrolled", x: 3.4, y: 1200.6 });
  say(window, { type: "scrolled", x: 5, y: 5 });
  say(before, { type: "scrolled", x: Number.NaN, y: 10 });
  say(before, { type: "scrolled", x: "1", y: 10 });
  expect(
    htmlScroll.recall({ key: "task:page.html", fingerprint: "a" }),
  ).toEqual({ x: 3, y: 1201 });
  say(before, { type: "scrolled", x: -5, y: 1e12 });
  expect(
    htmlScroll.recall({ key: "task:page.html", fingerprint: "a" }),
  ).toEqual({
    x: 0,
    y: 10_000_000,
  });
  say(before, { type: "scrolled", x: 0, y: 900 });

  say(before, { type: "loaded" });
  view.rerender(inTab(false, finding(CLOSED)));
  view.rerender(inTab(false, { ...finding(CLOSED), live: false }));
  expect(screen.queryByTitle("page.html")).not.toBeInTheDocument();
  view.rerender(inTab(true, finding(CLOSED)));
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");
  say(target, { type: "ready" });

  expect(post).toHaveBeenCalledWith(
    { type: "document", html: withFrameAgent(HTML, { x: 0, y: 900 }) },
    "*",
  );
});

it("sends the document where the task remembers it was read, as after a restart", () => {
  const key = readerKeyOf({ taskId: "task", path: "kept.html" });
  enterTask("task");
  rememberPanel("task", { tabs: ["kept.html"], doc: "kept.html" });
  rememberReadingScroll(key, { x: 0, y: 640, fingerprint: "a" });
  render(
    <FindProvider value={finding({ active: false })}>
      <HtmlReader
        title="page.html"
        tabKey={key}
        html={HTML}
        fingerprint="a"
        shown
        live
      />
    </FindProvider>,
  );
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");
  say(target, { type: "ready" });

  expect(post).toHaveBeenCalledWith(
    { type: "document", html: withFrameAgent(HTML, { x: 0, y: 640 }) },
    "*",
  );
});

it("draws from the top a file the task remembers at another fingerprint", () => {
  const key = readerKeyOf({ taskId: "task", path: "changed.html" });
  enterTask("task");
  rememberPanel("task", { tabs: ["changed.html"], doc: "changed.html" });
  rememberReadingScroll(key, { x: 0, y: 640, fingerprint: "old" });

  expect(htmlScroll.recall({ key, fingerprint: "a" })).toBeNull();
});

it("draws a changed file from the top", () => {
  const view = render(inTab(true, finding({ active: false })));
  say(frameWindow(), { type: "scrolled", x: 0, y: 900 });

  view.rerender(
    <FindProvider value={finding({ active: false })}>
      <HtmlReader
        title="page.html"
        tabKey="task:page.html"
        html="<p>New</p>"
        fingerprint="b"
        shown
        live
      />
    </FindProvider>,
  );
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");
  say(target, { type: "ready" });

  expect(post).toHaveBeenCalledWith(
    { type: "document", html: withFrameAgent("<p>New</p>") },
    "*",
  );
});

function zoomOf(frame: HTMLElement): string[] {
  return ["--page-zoom", "--page-x", "--page-y"].map((name) =>
    frame.style.getPropertyValue(name),
  );
}

function sized(width: number, height: number): void {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(
    height,
  );
}

function reader(tabKey: string, shown = true) {
  return (
    <HtmlReader
      title="page.html"
      tabKey={tabKey}
      html={HTML}
      fingerprint="a"
      shown={shown}
      live
    />
  );
}

it("zooms the page where the fingers pinch, and keeps it when it is shown again", () => {
  const { rerender } = render(reader("task:zoomed.html"));
  sized(400, 300);
  expect(zoomOf(screen.getByTitle("page.html"))).toEqual(["1", "0px", "0px"]);

  act(() => {
    say(frameWindow(), {
      type: "pinch",
      x: 100,
      y: 50,
      deltaY: -60,
      pinch: false,
    });
  });
  const zoomed = zoomOf(screen.getByTitle("page.html"));
  const { zoom, x, y } = documentZoom.viewOf("task:zoomed.html");
  expect(zoom).toBeGreaterThan(1);
  expect(x + 100 * zoom).toBeCloseTo(100);
  expect(y + 50 * zoom).toBeCloseTo(50);

  rerender(reader("task:zoomed.html", false));
  rerender(reader("task:zoomed.html"));
  expect(zoomOf(screen.getByTitle("page.html"))).toEqual(zoomed);
});

it("keeps the zoom of a page whose hidden tab leaves it no size", () => {
  const observers: (() => void)[] = [];
  vi.stubGlobal(
    "ResizeObserver",
    class extends NoResizeObserver {
      constructor(resized: () => void) {
        super();
        observers.push(resized);
      }
    },
  );
  render(reader("task:hidden-zoom.html"));
  sized(400, 300);
  act(() => {
    say(frameWindow(), {
      type: "pinch",
      x: 100,
      y: 50,
      deltaY: -60,
      pinch: false,
    });
  });
  const zoomed = documentZoom.viewOf("task:hidden-zoom.html");
  expect(zoomed.x).toBeLessThan(0);

  sized(0, 0);
  act(() => {
    for (const resized of observers) resized();
  });

  expect(documentZoom.viewOf("task:hidden-zoom.html")).toEqual(zoomed);
});

function wheel(init: WheelEventInit): WheelEvent {
  return new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
}

it("zooms where a trackpad pinches, though the window, not the frame, receives it", () => {
  render(reader("task:trackpad.html"));
  sized(400, 300);
  const page = screen.getByTitle("page.html");

  const scroll = wheel({ deltaY: 40, clientX: 100, clientY: 50 });
  act(() => {
    page.dispatchEvent(scroll);
  });
  expect(scroll.defaultPrevented).toBe(false);
  expect(documentZoom.viewOf("task:trackpad.html")).toEqual(ACTUAL_SIZE);

  const pinch = wheel({ deltaY: -8, clientX: 100, clientY: 50, ctrlKey: true });
  act(() => {
    page.dispatchEvent(pinch);
  });
  const { zoom, x, y } = documentZoom.viewOf("task:trackpad.html");

  expect(pinch.defaultPrevented).toBe(true);
  expect(zoom).toBeGreaterThan(1);
  expect(x + 100 * zoom).toBeCloseTo(100);
  expect(y + 50 * zoom).toBeCloseTo(50);
});

it("zooms a mouse's Ctrl + scroll notch as gently as a Cmd + scroll one", () => {
  render(reader("task:notch.html"));
  sized(400, 300);

  act(() => {
    say(frameWindow(), {
      type: "pinch",
      x: 0,
      y: 0,
      deltaY: -100,
      pinch: true,
    });
  });
  const ctrl = documentZoom.viewOf("task:notch.html").zoom;

  expect(ctrl).toBeGreaterThan(1);
  expect(ctrl).toBeLessThan(1.5);
});

it("tells the frame when the page is zoomed, and hands it what panning leaves", () => {
  render(reader("task:panned.html"));
  sized(400, 300);
  const post = vi.spyOn(frameWindow(), "postMessage");

  act(() => {
    say(frameWindow(), { type: "loaded" });
    say(frameWindow(), {
      type: "pinch",
      x: 0,
      y: 0,
      deltaY: -400,
      pinch: false,
    });
  });
  expect(post).toHaveBeenCalledWith({ type: "zoomed", zoomed: true }, "*");

  act(() => {
    say(frameWindow(), { type: "pan", x: 0, y: 100_000 });
  });
  const { zoom, y } = documentZoom.viewOf("task:panned.html");
  expect(y).toBeCloseTo(300 * (1 - zoom));
  expect(post).toHaveBeenLastCalledWith(
    { type: "scroll", x: 0, y: (1000 + y) / zoom },
    "*",
  );
});

function Tab({ shown }: { shown: boolean }) {
  return (
    <Activity mode={shown ? "visible" : "hidden"}>
      {reader("task:left.html", shown)}
    </Activity>
  );
}

it("tells a loaded frame when its tab is hidden, and when it is shown again", () => {
  const { rerender } = render(<Tab shown />);
  const post = vi.spyOn(frameWindow(), "postMessage");
  act(() => {
    say(frameWindow(), { type: "loaded" });
  });

  rerender(<Tab shown={false} />);
  expect(post).toHaveBeenLastCalledWith({ type: "shown", shown: false }, "*");

  rerender(<Tab shown />);
  expect(post).toHaveBeenCalledWith({ type: "shown", shown: true }, "*");
});

it("ignores a zoom it cannot trust, and one from another window", () => {
  render(reader("task:untrusted.html"));
  sized(400, 300);

  act(() => {
    say(frameWindow(), {
      type: "pinch",
      x: 0,
      y: 0,
      deltaY: "big",
      pinch: true,
    });
    say(frameWindow(), {
      type: "pinch",
      x: 0,
      y: 0,
      deltaY: Number.NaN,
      pinch: true,
    });
    say(frameWindow(), { type: "pinch", x: 0, y: 0, deltaY: -100 });
    say(window, { type: "pinch", x: 0, y: 0, deltaY: -100, pinch: true });
  });

  expect(documentZoom.viewOf("task:untrusted.html").zoom).toBe(1);
});
