import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

function search(
  query: string,
  move: Extract<ToFrame, { type: "find" }>["move"] = 0,
): void {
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
  let drawn = true;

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
    drawn = true;
    Object.defineProperty(page, "getClientRects", {
      configurable: true,
      value: () => (drawn ? [new DOMRect()] : []),
    });
    page.scrollTop = 0;
    page.scrollLeft = 0;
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
      "getClientRects",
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

  function scrolledTo(top: number): void {
    page.scrollTop = top;
    window.dispatchEvent(new Event("scroll"));
  }

  function drawFrames(): void {
    for (const run of frames.splice(0)) run();
  }

  it("goes back to where it was when its tab, which lost the position, is shown again", () => {
    measure(3000);
    agentFrom(null);
    scrolledTo(1500);
    drawFrames();

    fromParent({ type: "shown", shown: false });
    fromParent({ type: "shown", shown: true });
    scrolledTo(0);
    drawFrames();

    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
      left: 0,
      top: 1500,
      behavior: "instant",
    });
    expect(scrolledMessages()).toEqual([{ type: "scrolled", x: 0, y: 1500 }]);
  });

  it("keeps its position when the page loses it before it hears that its tab is hidden", () => {
    measure(3000);
    agentFrom(null);
    scrolledTo(1500);
    drawFrames();

    drawn = false;
    scrolledTo(0);
    fromParent({ type: "shown", shown: false });
    drawn = true;
    fromParent({ type: "shown", shown: true });
    drawFrames();

    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
      left: 0,
      top: 1500,
      behavior: "instant",
    });
    expect(scrolledMessages()).toEqual([{ type: "scrolled", x: 0, y: 1500 }]);
  });

  it("leaves a page that kept its position where it is", () => {
    measure(3000);
    agentFrom(null);
    scrolledTo(1500);
    drawFrames();

    fromParent({ type: "shown", shown: false });
    fromParent({ type: "shown", shown: true });
    drawFrames();
    expect(scrollTo).not.toHaveBeenCalled();

    scrolledTo(1600);
    drawFrames();
    expect(scrolledMessages().at(-1)).toEqual({
      type: "scrolled",
      x: 0,
      y: 1600,
    });
  });

  it("waits to be shown when its tab is hidden again before it is drawn", () => {
    measure(3000);
    agentFrom(null);
    scrolledTo(1500);
    drawFrames();

    fromParent({ type: "shown", shown: false });
    fromParent({ type: "shown", shown: true });
    fromParent({ type: "shown", shown: false });
    scrolledTo(0);
    drawFrames();
    expect(scrollTo).not.toHaveBeenCalled();

    fromParent({ type: "shown", shown: true });
    drawFrames();
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("gives up after a few seconds and goes as far as the page allows", () => {
    vi.useFakeTimers();
    agentFrom({ x: 0, y: 1500 });
    vi.advanceTimersByTime(3001);

    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});

function wheel(init: WheelEventInit, on: EventTarget = window): WheelEvent {
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  on.dispatchEvent(event);
  return event;
}

function fromParent(data: ToFrame): void {
  window.dispatchEvent(
    new MessageEvent("message", { data, source: window.parent }),
  );
}

function zoomMessages(): FromFrame[] {
  return told.filter(
    (message) => message.type === "pinch" || message.type === "pan",
  );
}

describe("frameAgent zoom", () => {
  const page = document.documentElement;
  let scrollBy = vi.fn();

  beforeEach(() => {
    scrollBy = vi.fn();
    Object.defineProperty(page, "scrollBy", {
      configurable: true,
      value: scrollBy,
    });
    agentFrom(null);
  });

  afterEach(() => {
    Reflect.deleteProperty(page, "scrollBy");
    document.body.innerHTML = "";
  });

  it("turns a pinch and a Cmd + scroll into a zoom where the pointer is", () => {
    const pinch = wheel({
      deltaY: -4,
      ctrlKey: true,
      clientX: 30,
      clientY: 40,
    });
    const commandScroll = wheel({ deltaY: 3, deltaMode: 1, metaKey: true });

    expect(pinch.defaultPrevented).toBe(true);
    expect(commandScroll.defaultPrevented).toBe(true);
    expect(zoomMessages()).toEqual([
      { type: "pinch", x: 30, y: 40, deltaY: -4, pinch: true },
      { type: "pinch", x: 0, y: 0, deltaY: 48, pinch: false },
    ]);
  });

  it("leaves a plain scroll to the page while it is at its actual size", () => {
    const scroll = wheel({ deltaY: 40 });

    expect(scroll.defaultPrevented).toBe(false);
    expect(zoomMessages()).toEqual([]);
  });

  it("pans a zoomed page with a plain scroll, until it is zoomed out", () => {
    fromParent({ type: "zoomed", zoomed: true });
    const zoomedScroll = wheel({ deltaX: 5, deltaY: 40 });
    fromParent({ type: "zoomed", zoomed: false });
    const scroll = wheel({ deltaY: 40 });

    expect(zoomedScroll.defaultPrevented).toBe(true);
    expect(scroll.defaultPrevented).toBe(false);
    expect(zoomMessages()).toEqual([{ type: "pan", x: 5, y: 40 }]);
  });

  it("leaves a scroll to a box of the page that can still scroll that way", () => {
    document.body.innerHTML =
      '<div id="box" style="overflow-y:auto"><p id="line">text</p></div>';
    const box = document.querySelector("#box") ?? document.body;
    const line = document.querySelector("#line") ?? document.body;
    for (const [name, value] of [
      ["scrollHeight", 400],
      ["clientHeight", 100],
    ] as const) {
      Object.defineProperty(box, name, { configurable: true, value });
    }
    fromParent({ type: "zoomed", zoomed: true });

    const down = wheel({ deltaY: 40 }, line);
    const up = wheel({ deltaY: -40 }, box);

    expect(down.defaultPrevented).toBe(false);
    expect(up.defaultPrevented).toBe(true);
  });

  it("scrolls the page by what the zoomed view could not pan", () => {
    fromParent({ type: "scroll", x: 0, y: 120 });
    fromParent({ type: "scroll", x: Number.NaN, y: 1 });

    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(scrollBy).toHaveBeenCalledWith({
      left: 0,
      top: 120,
      behavior: "instant",
    });
  });

  it("ignores a zoom message from another window", () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "zoomed", zoomed: true },
        source: null,
      }),
    );

    expect(wheel({ deltaY: 40 }).defaultPrevented).toBe(false);
  });
});
