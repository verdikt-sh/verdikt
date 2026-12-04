import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  type FromFrame,
  frameAgent,
  type ToFrame,
} from "~/features/reader/lib/html/frame-agent";

let told: FromFrame[] = [];
let listening: [
  string,
  EventListenerOrEventListenerObject,
  boolean | AddEventListenerOptions | undefined,
][] = [];

function search(query: string, move: ToFrame["move"] = 0): void {
  window.dispatchEvent(
    new MessageEvent("message", {
      data: { type: "find", query, move } satisfies ToFrame,
      source: window,
    }),
  );
}

function lastFound(): { total: number; current: number } {
  const found = told.filter((message) => message.type === "found").at(-1);
  if (found?.type !== "found") throw new Error("nothing found yet");
  return { total: found.total, current: found.current };
}

beforeEach(() => {
  told = [];
  document.body.innerHTML =
    "<h1>Redis vs memory</h1><p>Use <b>Re</b>dis for the shared limit.</p><div>one</div><div>redis</div><script>redis</script>";
  vi.spyOn(window, "postMessage").mockImplementation((message: unknown) => {
    told.push(message as FromFrame);
  });
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: () => null,
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => ({ bottom: 10 }),
  });
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  reduceMotion(false);
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation(
    (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      listening.push([type, listener, options]);
      add(type, listener, options);
    },
  );
  frameAgent();
});

afterEach(() => {
  for (const [type, listener, options] of listening) {
    window.removeEventListener(type, listener, options);
  }
  listening = [];
  vi.restoreAllMocks();
});

function clicked(id: string): boolean {
  return !document
    .getElementById(id)
    ?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
}

describe("frameAgent", () => {
  it("says it is loaded", () => {
    expect(told).toContainEqual({ type: "loaded" });
  });

  it("counts every match of the page, one cut by an element included, and starts at the first", () => {
    search("redis");

    expect(lastFound()).toEqual({ total: 3, current: 1 });
  });

  it("moves to the next and the previous match, and wraps", () => {
    search("redis");
    search("redis", 1);
    expect(lastFound().current).toBe(2);
    search("redis", 1);
    search("redis", 1);
    expect(lastFound().current).toBe(1);
    search("redis", -1);
    expect(lastFound().current).toBe(3);
  });

  it("finds nothing for an unknown word and for an empty query", () => {
    search("nowhere");
    expect(lastFound()).toEqual({ total: 0, current: 0 });
    search("");
    expect(lastFound()).toEqual({ total: 0, current: 0 });
  });

  it("ignores a message that does not come from its parent", () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "find", query: "redis", move: 0 },
        source: null,
      }),
    );

    expect(told.filter((message) => message.type === "found")).toEqual([]);
  });

  it("relays Escape to the page", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(told).toContainEqual({ type: "key", key: "Escape" });
  });

  it("keeps a link to the web from navigating the frame, and lets an anchor of the page scroll", () => {
    document.body.innerHTML =
      '<a id="web" href="https://example.com/">web</a><a id="here" href="#end">here</a><p id="end">end</p>';
    expect(clicked("web")).toBe(true);
    expect(clicked("here")).toBe(false);
  });
});

function agentFrom(point: { x: number; y: number } | null): void {
  for (const [type, listener, options] of listening) {
    window.removeEventListener(type, listener, options);
  }
  listening = [];
  told = [];
  frameAgent(point);
}

function scrolledMessages(): FromFrame[] {
  return told.filter((message) => message.type === "scrolled");
}

describe("frameAgent scroll", () => {
  const page = document.documentElement;
  let frames: (() => void)[] = [];
  let resized: (() => void)[] = [];
  let scrollTo = vi.fn();

  function measure(height: number): void {
    for (const [name, value] of [
      ["scrollHeight", height],
      ["clientHeight", 800],
      ["scrollWidth", 1000],
      ["clientWidth", 1000],
    ] as const) {
      Object.defineProperty(page, name, { configurable: true, value });
    }
  }

  beforeEach(() => {
    frames = [];
    resized = [];
    scrollTo = vi.fn();
    measure(800);
    Object.defineProperty(page, "scrollTo", {
      configurable: true,
      value: scrollTo,
    });
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
      frames.push(run);
      return frames.length;
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(run: () => void) {
          resized.push(run);
        }
        observe() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    for (const name of [
      "scrollHeight",
      "clientHeight",
      "scrollWidth",
      "clientWidth",
      "scrollTo",
    ]) {
      Reflect.deleteProperty(page, name);
    }
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reports the scroll position once per frame, and nothing at rest", () => {
    agentFrom(null);
    expect(frames).toHaveLength(0);
    page.scrollTop = 120;
    page.scrollLeft = 4;
    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
    expect(frames).toHaveLength(1);
    frames[0]?.();

    expect(scrolledMessages()).toEqual([{ type: "scrolled", x: 4, y: 120 }]);
  });

  it("goes to the saved position as soon as the page is long enough, and then stops watching", () => {
    measure(3000);
    agentFrom({ x: 0, y: 1500 });

    expect(scrollTo).toHaveBeenCalledWith({
      left: 0,
      top: 1500,
      behavior: "instant",
    });
    scrollTo.mockClear();
    resized[0]?.();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("waits for a report that builds its content late, and reports nothing meanwhile", () => {
    agentFrom({ x: 0, y: 1500 });
    window.dispatchEvent(new Event("scroll"));
    expect(frames).toHaveLength(0);
    expect(scrollTo).not.toHaveBeenCalled();

    measure(3000);
    resized[0]?.();

    expect(scrollTo).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("scroll"));
    expect(frames).toHaveLength(1);
  });

  it("never fights the reader: a wheel turn ends the restore", () => {
    agentFrom({ x: 0, y: 1500 });
    window.dispatchEvent(new Event("wheel"));
    measure(3000);
    resized[0]?.();

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("gives up after a few seconds and goes as far as the page allows", () => {
    vi.useFakeTimers();
    agentFrom({ x: 0, y: 1500 });
    vi.advanceTimersByTime(3001);

    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});

function press(key: string, init: KeyboardEventInit = {}): boolean {
  return (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    }),
  );
}

function release(key: string): void {
  document.body.dispatchEvent(
    new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true }),
  );
}

function pointer({
  type,
  x,
  y,
}: {
  type: string;
  x: number;
  y: number;
}): boolean {
  return document.body.dispatchEvent(
    new MouseEvent(type, {
      clientX: x,
      clientY: y,
      button: 0,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function zoomMessages(): FromFrame[] {
  return told.filter(
    (message) => message.type === "zoom" || message.type === "zoom-wheel",
  );
}

function measuredMessages(): FromFrame[] {
  return told.filter((message) => message.type === "measured");
}

function reduceMotion(reduce: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query === "(prefers-reduced-motion: reduce)",
  }));
}

describe("frameAgent zoom", () => {
  const page = document.documentElement;
  let frames: (() => void)[] = [];
  let scrollBy = vi.fn();

  function size(width: number, viewport: number): void {
    for (const [name, value] of [
      ["scrollWidth", width],
      ["clientWidth", viewport],
      ["clientHeight", 800],
    ] as const) {
      Object.defineProperty(page, name, { configurable: true, value });
    }
  }

  beforeEach(() => {
    frames = [];
    scrollBy = vi.fn();
    size(1200, 600);
    Object.defineProperty(page, "scrollBy", {
      configurable: true,
      value: scrollBy,
    });
    Object.defineProperty(Element.prototype, "setPointerCapture", {
      configurable: true,
      value: () => null,
    });
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
      frames.push(run);
      return frames.length;
    });
    agentFrom(null);
  });

  afterEach(() => {
    for (const name of [
      "scrollWidth",
      "clientWidth",
      "clientHeight",
      "scrollBy",
    ]) {
      Reflect.deleteProperty(page, name);
    }
    vi.unstubAllGlobals();
  });

  it("reports the page's width once it is loaded and each time it changes", () => {
    expect(told).toContainEqual({
      type: "measured",
      width: 1200,
      viewport: 600,
    });
    told = [];
    size(600, 600);
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("resize"));
    for (const frame of frames) frame();

    expect(measuredMessages()).toEqual([
      { type: "measured", width: 600, viewport: 600 },
    ]);
  });

  it("turns a pinch and a Cmd + scroll into a zoom, and leaves a plain scroll to the page", () => {
    const pinch = new WheelEvent("wheel", {
      deltaY: -10,
      ctrlKey: true,
      cancelable: true,
    });
    const commandScroll = new WheelEvent("wheel", {
      deltaY: 40,
      metaKey: true,
      cancelable: true,
    });
    const scroll = new WheelEvent("wheel", { deltaY: 40, cancelable: true });
    window.dispatchEvent(pinch);
    window.dispatchEvent(commandScroll);
    window.dispatchEvent(scroll);

    expect(pinch.defaultPrevented).toBe(true);
    expect(commandScroll.defaultPrevented).toBe(true);
    expect(scroll.defaultPrevented).toBe(false);
    expect(zoomMessages()).toEqual([
      { type: "zoom-wheel", deltaY: -10, pinch: true },
      { type: "zoom-wheel", deltaY: 40, pinch: false },
    ]);
  });

  it("turns Cmd + plus, Cmd + minus and Cmd + 0 into a zoom, and leaves a plain key to the page", () => {
    expect(press("=", { metaKey: true })).toBe(false);
    expect(press("+", { ctrlKey: true, shiftKey: true })).toBe(false);
    expect(press("-", { metaKey: true })).toBe(false);
    expect(press("0", { metaKey: true })).toBe(false);
    expect(press("-")).toBe(true);

    expect(zoomMessages()).toEqual([
      { type: "zoom", to: "in" },
      { type: "zoom", to: "in" },
      { type: "zoom", to: "out" },
      { type: "zoom", to: "actual" },
    ]);
  });

  it("moves the page while Space is held and the pointer drags", () => {
    expect(press(" ")).toBe(false);
    pointer({ type: "pointerdown", x: 100, y: 100 });
    pointer({ type: "pointermove", x: 80, y: 70 });
    pointer({ type: "pointerup", x: 80, y: 70 });
    release(" ");

    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(scrollBy).toHaveBeenCalledWith({
      left: 20,
      top: 30,
      behavior: "instant",
    });
  });

  it("keeps the click that ends a drag from reaching the page", () => {
    press(" ");
    pointer({ type: "pointerdown", x: 100, y: 100 });
    pointer({ type: "pointermove", x: 80, y: 70 });
    pointer({ type: "pointerup", x: 80, y: 70 });

    expect(pointer({ type: "click", x: 80, y: 70 })).toBe(false);
    release(" ");
    expect(pointer({ type: "click", x: 80, y: 70 })).toBe(true);
  });

  it("still pages down on Space when nothing was dragged, and up with Shift", () => {
    press(" ");
    release(" ");
    press(" ", { shiftKey: true });
    release(" ");

    expect(scrollBy).toHaveBeenNthCalledWith(1, {
      top: 700,
      behavior: "smooth",
    });
    expect(scrollBy).toHaveBeenNthCalledWith(2, {
      top: -700,
      behavior: "smooth",
    });
  });

  it("pages down on Space without motion when the reader reduces motion", () => {
    reduceMotion(true);

    press(" ");
    release(" ");

    expect(scrollBy).toHaveBeenCalledWith({ top: 700, behavior: "instant" });
  });

  it("leaves Space to a field, a button and a drag without it", () => {
    document.body.innerHTML = '<input id="field"><button id="go">Go</button>';
    document.getElementById("field")?.focus();
    expect(press(" ")).toBe(true);
    document.getElementById("go")?.focus();
    expect(press(" ")).toBe(true);
    document.body.focus();
    pointer({ type: "pointerdown", x: 100, y: 100 });
    pointer({ type: "pointermove", x: 80, y: 70 });

    expect(scrollBy).not.toHaveBeenCalled();
  });
});
