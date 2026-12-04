import { act, render, screen } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, expect, it, vi } from "vitest";

import {
  type FindState,
  FindProvider,
} from "~/features/reader/components/find/find-context";
import { HtmlReader } from "~/features/reader/components/html-reader";
import { withFrameAgent } from "~/features/reader/lib/html/frame-document";
import { htmlScroll } from "~/features/reader/stores/html-scroll";
import { htmlZoom } from "~/features/reader/stores/html-zoom";

vi.mock("~/lib/host", () => ({
  documentFrameUrl: "verdikt-document://frame/",
}));

const HTML = "<h1>Rate limits</h1>";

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

afterEach(() => {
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
      />
    </FindProvider>,
  );
  say(target, { type: "key", key: "Escape" });
  document.removeEventListener("keydown", seen);

  expect(closed.close).not.toHaveBeenCalled();
  expect(seen).toHaveBeenCalledTimes(1);
});

function inTab(shown: boolean, state: FindState) {
  return (
    <FindProvider value={state}>
      <Activity mode={shown ? "visible" : "hidden"}>
        <HtmlReader
          title="page.html"
          tabKey="task:page.html"
          html={HTML}
          fingerprint="a"
          shown={shown}
        />
      </Activity>
    </FindProvider>
  );
}

it("keeps no frame alive while its tab is hidden, and mounts a fresh one when it is shown again", () => {
  const state = finding({ active: false });
  const view = render(inTab(true, state));
  const first = screen.getByTitle("page.html");

  view.rerender(inTab(false, state));
  expect(screen.queryByTitle("page.html")).not.toBeInTheDocument();

  view.rerender(inTab(true, state));
  const second = screen.getByTitle("page.html");
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");
  say(target, { type: "ready" });

  expect(second).not.toBe(first);
  expect(post).toHaveBeenCalledWith(
    { type: "document", html: withFrameAgent(HTML) },
    "*",
  );
});

it("finds in the frame after the tab was hidden and shown again", () => {
  const closed = finding({ active: false });
  const view = render(inTab(true, closed));
  const before = frameWindow();
  say(before, { type: "ready" });
  say(before, { type: "loaded" });
  view.rerender(inTab(false, closed));
  view.rerender(inTab(true, closed));
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");
  say(target, { type: "ready" });
  say(target, { type: "loaded" });

  view.rerender(inTab(true, finding({ query: "redis" })));

  expect(post).toHaveBeenLastCalledWith(
    { type: "find", query: "redis", move: 0 },
    "*",
  );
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

  view.rerender(inTab(false, finding({ active: false })));
  view.rerender(inTab(true, finding({ active: false })));
  const target = frameWindow();
  const post = vi.spyOn(target, "postMessage");
  say(target, { type: "ready" });

  expect(post).toHaveBeenCalledWith(
    { type: "document", html: withFrameAgent(HTML, { x: 0, y: 900 }) },
    "*",
  );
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

function zoomOf(frame: HTMLElement): string {
  return frame.style.getPropertyValue("--page-zoom");
}

it("draws the page at its own zoom level, and keeps that level when it is shown again", () => {
  const { rerender } = render(
    <HtmlReader
      title="page.html"
      tabKey="task:zoomed.html"
      html={HTML}
      fingerprint="a"
      shown
    />,
  );
  expect(zoomOf(screen.getByTitle("page.html"))).toBe("1");

  act(() => {
    say(frameWindow(), { type: "zoom", to: "in" });
  });
  expect(zoomOf(screen.getByTitle("page.html"))).toBe("1.1");

  rerender(
    <HtmlReader
      title="page.html"
      tabKey="task:zoomed.html"
      html={HTML}
      fingerprint="a"
      shown={false}
    />,
  );
  rerender(
    <HtmlReader
      title="page.html"
      tabKey="task:zoomed.html"
      html={HTML}
      fingerprint="a"
      shown
    />,
  );
  expect(zoomOf(screen.getByTitle("page.html"))).toBe("1.1");
});

it("zooms by the frame's pinch and keys, and fits the width the frame measured", () => {
  render(
    <HtmlReader
      title="page.html"
      tabKey="task:pinched.html"
      html={HTML}
      fingerprint="a"
      shown
    />,
  );

  act(() => {
    say(frameWindow(), { type: "zoom-wheel", deltaY: -100, pinch: true });
  });
  expect(htmlZoom.levelOf("task:pinched.html")).toBeGreaterThan(1);

  act(() => {
    say(frameWindow(), { type: "zoom", to: "actual" });
    say(frameWindow(), { type: "measured", width: 1600, viewport: 800 });
    htmlZoom.fit("task:pinched.html");
  });
  expect(htmlZoom.levelOf("task:pinched.html")).toBe(0.5);
});

it("ignores a zoom it cannot trust, and one from another window", () => {
  render(
    <HtmlReader
      title="page.html"
      tabKey="task:untrusted.html"
      html={HTML}
      fingerprint="a"
      shown
    />,
  );

  act(() => {
    say(frameWindow(), { type: "zoom", to: "max" });
    say(frameWindow(), { type: "zoom-wheel", deltaY: "big", pinch: true });
    say(frameWindow(), { type: "zoom-wheel", deltaY: Number.NaN, pinch: true });
    say(window, { type: "zoom", to: "in" });
  });

  expect(htmlZoom.levelOf("task:untrusted.html")).toBe(1);
});
