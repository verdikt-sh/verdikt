import type { ILink, ILinkProvider, Terminal } from "@xterm/xterm";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { createXterm } from "~/features/terminal/lib/xterm-factory";
import type {
  Xterm,
  XtermCallbacks,
  XtermOptions,
} from "~/features/terminal/lib/xterm-factory";
import { takeXterm } from "~/features/terminal/lib/xterm-keep";
import type * as TokenColour from "~/lib/token-colour";
import type { Rgba } from "~/lib/token-colour";

type FakeWebgl = {
  disposed: number;
  canvases: HTMLCanvasElement[];
  loseContext(): void;
};

const terminals = vi.hoisted(() => ({
  created: [] as Terminal[],
  linkProviders: [] as ILinkProvider[],
  wheelHandlers: [] as ((event: WheelEvent) => boolean)[],
}));

vi.mock("@xterm/xterm", async (importOriginal) => {
  const xterm = await importOriginal<{ Terminal: typeof Terminal }>();
  return {
    ...xterm,
    Terminal: class extends xterm.Terminal {
      public constructor(
        ...options: ConstructorParameters<typeof xterm.Terminal>
      ) {
        super(...options);
        terminals.created.push(this);
      }

      public override attachCustomWheelEventHandler(
        handler: (event: WheelEvent) => boolean,
      ) {
        terminals.wheelHandlers.push(handler);
        super.attachCustomWheelEventHandler(handler);
      }

      public override registerLinkProvider(provider: ILinkProvider) {
        terminals.linkProviders.push(provider);
        return super.registerLinkProvider(provider);
      }
    },
  };
});

type Opened = Xterm & { term: Terminal };

type Clipboard = { text: string; types: string[] };

const brand = vi.hoisted(() => ({
  rgba: undefined as Rgba | undefined,
}));

vi.mock("~/lib/token-colour", async (importOriginal) => {
  const actual = await importOriginal<typeof TokenColour>();
  return {
    ...actual,
    readColour: (colour: string) => brand.rgba ?? actual.readColour(colour),
  };
});

const webgl = vi.hoisted(() => ({
  fails: false,
  created: [] as FakeWebgl[],
}));

vi.mock("@xterm/addon-webgl", () => ({
  WebglAddon: class {
    public disposed = 0;
    public canvases: HTMLCanvasElement[] = [];
    private readonly lossListeners: (() => void)[] = [];

    public constructor() {
      if (webgl.fails) {
        throw new Error("WebGL2 is not available");
      }
      webgl.created.push(this);
    }

    public activate(terminal: Terminal): void {
      this.canvases = [0, 1].map(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 1380;
        canvas.height = 1496;
        return canvas;
      });
      terminal.element?.append(...this.canvases);
    }

    public onContextLoss(listener: () => void) {
      this.lossListeners.push(listener);
      return { dispose: () => undefined };
    }

    public dispose(): void {
      this.disposed += 1;
    }

    public loseContext(): void {
      for (const listener of this.lossListeners) listener();
    }
  },
}));

const CELL_PX = 20;

const opened: Xterm[] = [];
const observedResizes: (() => void)[] = [];
const ratioListeners = new Map<string, () => void>();

function moveToScreenOfRatio(ratio: number): void {
  const watched = ratioListeners.get(
    `(resolution: ${window.devicePixelRatio}dppx)`,
  );
  vi.stubGlobal("devicePixelRatio", ratio);
  watched?.();
}

beforeEach(() => {
  webgl.fails = false;
  webgl.created.length = 0;
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: (_type: string, listener: () => void) => {
      ratioListeners.set(query, listener);
    },
    removeEventListener: () => {
      ratioListeners.delete(query);
    },
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      public constructor(callback: () => void) {
        observedResizes.push(callback);
      }
      public observe(): void {}
      public disconnect(): void {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    callback();
    return 0;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  terminals.created.length = 0;
  terminals.linkProviders.length = 0;
  terminals.wheelHandlers.length = 0;
  observedResizes.length = 0;
  ratioListeners.clear();
  for (const xterm of opened.splice(0)) {
    xterm.dispose();
  }
  document.body.replaceChildren();
  document.documentElement.classList.remove("dark", "other");
  delete document.documentElement.dataset.lightTheme;
});

function open(
  resize: XtermCallbacks["resize"] = vi.fn(async () => undefined),
  onResizeResult: XtermCallbacks["onResizeResult"] = vi.fn(),
): Opened {
  return openWith({ resize, onResizeResult });
}

function openWith(callbacks: Partial<XtermCallbacks & XtermOptions>): Opened {
  const container = document.createElement("div");
  document.body.append(container);
  const xterm = createXterm(container, {
    resize: vi.fn(async () => undefined),
    onResizeResult: vi.fn(),
    input: vi.fn(),
    onLinkHover: vi.fn(),
    onPasteUnsafe: vi.fn(),
    pathLinks: () => null,
    platform: null,
    ...callbacks,
  });
  opened.push(xterm);
  const term = terminals.created.at(-1);
  if (term === undefined) {
    throw new Error("createXterm opened no terminal");
  }
  return { ...xterm, term };
}

async function written(xterm: Xterm, data: string): Promise<void> {
  await new Promise<void>((resolve) => {
    xterm.write(data, resolve);
  });
}

async function replayed(xterm: Xterm, snapshot: string): Promise<void> {
  xterm.writeSnapshot(snapshot);
  await written(xterm, "");
}

function pasteInto(xterm: Opened, clipboard: string | Clipboard): Event {
  const { text, types } =
    typeof clipboard === "string" ? { text: clipboard, types: [] } : clipboard;
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData: (type: string) => (type === "text/plain" ? text : ""),
      items: types.map((type) => ({ kind: "file", type })),
    },
  });
  xterm.term.textarea?.dispatchEvent(event);
  return event;
}

function stubClipboard(): ReturnType<typeof vi.fn> {
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  return writeText;
}

it("opens a terminal with the options the page relies on", () => {
  const { term } = open();

  expect(term.element?.parentElement).toBeInstanceOf(HTMLDivElement);
  expect(term.options.scrollback).toBe(5000);
  expect(term.options.minimumContrastRatio).toBe(4.5);
  expect(term.options.screenReaderMode).toBe(true);
  expect(term.options.allowProposedApi).toBe(true);
  expect(term.unicode.activeVersion).toBe("11");
});

it("renders through WebGL when it can", () => {
  open();

  expect(webgl.created).toHaveLength(1);
});

it("falls back to the DOM renderer when WebGL cannot start", () => {
  webgl.fails = true;

  const { term } = open();

  expect(term.element).toBeDefined();
  expect(webgl.created).toHaveLength(0);
});

it("drops WebGL for good once its context is lost", () => {
  open();
  const [addon] = webgl.created;

  addon?.loseContext();

  expect(addon?.disposed).toBe(1);
  expect(webgl.created).toHaveLength(1);
});

it("keeps WebGL while parked, so a return at any moment finds it as it was", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const xterm = open();
    const [first] = webgl.created;

    xterm.park();
    vi.advanceTimersByTime(60_000);
    xterm.unpark();

    expect(first?.disposed).toBe(0);
    expect(webgl.created).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it("lets WebGL go a second after it is released while parked, and takes it back once shown again", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const xterm = open();
    const [first] = webgl.created;

    xterm.park();
    xterm.releaseWebgl();
    xterm.releaseWebgl();
    vi.advanceTimersByTime(999);
    expect(first?.disposed).toBe(0);
    vi.advanceTimersByTime(1);
    expect(first?.disposed).toBe(1);

    xterm.unpark();
    expect(webgl.created).toHaveLength(2);
    xterm.unpark();
    expect(webgl.created).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps WebGL when it is shown again before the release is due, or released while on screen", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const xterm = open();
    const [first] = webgl.created;

    xterm.park();
    xterm.releaseWebgl();
    xterm.unpark();
    xterm.releaseWebgl();
    vi.advanceTimersByTime(5000);

    expect(first?.disposed).toBe(0);
    expect(webgl.created).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

function sizes(canvases: HTMLCanvasElement[] | undefined): number[][] {
  return (canvases ?? []).map((canvas) => [canvas.width, canvas.height]);
}

function withTimers(test: () => void): void {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    test();
  } finally {
    vi.useRealTimers();
  }
}

it("gives back the drawing buffers of WebGL a second after it is shelved, and redraws at their size once taken off", () => {
  withTimers(() => {
    const xterm = open();
    const canvases = webgl.created[0]?.canvases;
    const refresh = vi.spyOn(xterm.term, "refresh");

    xterm.shelve();
    xterm.shelve();
    vi.advanceTimersByTime(999);
    expect(sizes(canvases)).toEqual([
      [1380, 1496],
      [1380, 1496],
    ]);
    vi.advanceTimersByTime(1);
    expect(sizes(canvases)).toEqual([
      [1, 1],
      [1, 1],
    ]);
    expect(webgl.created[0]?.disposed).toBe(0);

    xterm.unshelve();
    expect(sizes(canvases)).toEqual([
      [1380, 1496],
      [1380, 1496],
    ]);
    expect(refresh).toHaveBeenCalledWith(0, xterm.term.rows - 1);
    refresh.mockClear();
    xterm.unshelve();
    expect(refresh).not.toHaveBeenCalled();
  });
});

it("keeps the drawing buffers when taken off the shelf before the second is up", () => {
  withTimers(() => {
    const xterm = open();
    const canvases = webgl.created[0]?.canvases;
    const refresh = vi.spyOn(xterm.term, "refresh");

    xterm.shelve();
    xterm.unshelve();
    vi.advanceTimersByTime(5000);

    expect(sizes(canvases)).toEqual([
      [1380, 1496],
      [1380, 1496],
    ]);
    expect(refresh).not.toHaveBeenCalled();
  });
});

it("leaves the drawing buffers the terminal sized again while they were on the shelf", () => {
  withTimers(() => {
    const xterm = open();
    const canvases = webgl.created[0]?.canvases ?? [];
    const refresh = vi.spyOn(xterm.term, "refresh");

    xterm.shelve();
    vi.advanceTimersByTime(1000);
    for (const canvas of canvases) canvas.width = 1500;
    xterm.unshelve();

    expect(canvases.map((canvas) => canvas.width)).toEqual([1500, 1500]);
    expect(refresh).not.toHaveBeenCalled();
  });
});

it("has no drawing buffer to give back once WebGL is gone", () => {
  withTimers(() => {
    const xterm = open();
    const canvases = webgl.created[0]?.canvases;
    xterm.park();
    xterm.releaseWebgl();
    vi.advanceTimersByTime(1000);

    xterm.shelve();
    vi.advanceTimersByTime(1000);

    expect(sizes(canvases)).toEqual([
      [1380, 1496],
      [1380, 1496],
    ]);
  });
});

it("stays on the DOM renderer when shown again after WebGL was lost or never started", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const lost = open();
    webgl.created[0]?.loseContext();
    lost.park();
    lost.releaseWebgl();
    vi.advanceTimersByTime(1000);
    lost.unpark();
    expect(webgl.created).toHaveLength(1);

    webgl.fails = true;
    const never = open();
    never.park();
    never.releaseWebgl();
    vi.advanceTimersByTime(1000);
    webgl.fails = false;
    never.unpark();
    expect(webgl.created).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it("leaves the screen as it is when the snapshot replayed is the one it already shows", async () => {
  const xterm = open();
  await replayed(xterm, "fake claude");
  const resets = vi.fn();
  const listening = xterm.term.parser.registerEscHandler({ final: "c" }, () => {
    resets();
    return false;
  });

  await replayed(xterm, "fake claude");
  expect(resets).not.toHaveBeenCalled();

  await written(xterm, "\r\nmore");
  await replayed(xterm, "fake claude");
  await replayed(xterm, "fake claude, later");
  expect(resets).toHaveBeenCalledTimes(2);
  listening.dispose();
});

it("hides its cursor while it shows a still screen, and shows it again after", () => {
  const xterm = open();

  xterm.hideCursor(true);
  expect(xterm.term.options.cursorInactiveStyle).toBe("none");
  xterm.hideCursor(false);
  expect(xterm.term.options.cursorInactiveStyle).toBe("outline");
});

it("clips a still screen under the last row it wrote, the cursor's or the last that holds text, even for output still being parsed, and shows it whole again after", async () => {
  const xterm = open();
  const element = xterm.term.element?.parentElement;
  const screen = xterm.term.element?.querySelector(".xterm-screen");
  if (element === null || element === undefined || !screen) {
    throw new Error("the terminal opened no screen");
  }
  Object.defineProperty(screen, "offsetHeight", {
    value: xterm.term.rows * CELL_PX,
  });

  xterm.write("claude: no such model\r\ntry again\r\n");
  xterm.showWrittenOnly(true);
  await written(xterm, "");
  expect(element).toHaveStyle({
    maxHeight: `${3 * CELL_PX}px`,
    overflow: "hidden",
  });

  await written(xterm, "\u001B[10;1Hlower\u001B[1;1H");
  xterm.showWrittenOnly(true);
  expect(element).toHaveStyle({ maxHeight: `${10 * CELL_PX}px` });

  xterm.showWrittenOnly(false);
  await written(xterm, "");
  expect(element.getAttribute("style")).not.toMatch(/max-height|overflow/u);
});

it("says once that something is drawn, not for a screen a program only cleared", async () => {
  const xterm = open();
  const drawn = vi.fn();
  const stopped = vi.fn();
  xterm.whenDrawn(drawn);
  xterm.whenDrawn(stopped)();

  await written(xterm, "\u001B[?1049h\u001B[2J\u001B[H  ");
  xterm.term.refresh(0, xterm.term.rows - 1);
  expect(drawn).not.toHaveBeenCalled();

  await written(xterm, "the conversation");
  await vi.waitFor(() => {
    expect(drawn).toHaveBeenCalledOnce();
  });
  await written(xterm, " goes on");
  xterm.term.refresh(0, xterm.term.rows - 1);

  expect(drawn).toHaveBeenCalledOnce();
  expect(stopped).not.toHaveBeenCalled();
});

it("repaints its whole screen when shown again, even with nothing new to write", () => {
  const xterm = open();
  const refresh = vi.spyOn(xterm.term, "refresh");

  xterm.park();
  xterm.unpark();

  expect(refresh).toHaveBeenCalledWith(0, xterm.term.rows - 1);
});

it("reads its screen to screen readers again only once it is shown and painted, never while parked", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const xterm = open();

    xterm.park();
    expect(xterm.term.options.screenReaderMode).toBe(false);
    xterm.unpark();
    expect(xterm.term.options.screenReaderMode).toBe(false);
    vi.runAllTimers();
    expect(xterm.term.options.screenReaderMode).toBe(true);

    xterm.park();
    xterm.unpark();
    xterm.park();
    vi.runAllTimers();
    expect(xterm.term.options.screenReaderMode).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("asks for no new grid while parked, even when its element is resized", () => {
  const resize = vi.fn(async () => undefined);
  const xterm = open(resize);
  const fit = vi.spyOn(xterm.term, "resize");

  xterm.park();
  observedResizes.at(-1)?.();

  expect(fit).not.toHaveBeenCalled();
  expect(resize).not.toHaveBeenCalled();
});

it("takes its colours from the theme, and reads it again on a switch to dark", async () => {
  const theme = vi.fn(() =>
    document.documentElement.classList.contains("dark")
      ? { background: "#0f0f0f" }
      : { background: "#f7f7f7" },
  );
  const { term } = openWith({ theme });
  expect(term.options.theme?.background).toBe("#f7f7f7");

  document.documentElement.classList.add("other");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(theme).toHaveBeenCalledTimes(1);

  document.documentElement.classList.add("dark");
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(term.options.theme?.background).toBe("#0f0f0f");
});

it("reads its colours again when another theme of the same mode is picked", async () => {
  const theme = vi.fn(() => ({ background: "#f7f7f7" }));
  openWith({ theme });

  document.documentElement.dataset.lightTheme = "paper";

  await vi.waitFor(() => {
    expect(theme).toHaveBeenCalledTimes(2);
  });
});

it("tells the PTY each size the terminal takes", () => {
  const resize = vi.fn(async () => undefined);
  const { term } = open(resize);

  term.resize(100, 30);

  expect(resize).toHaveBeenCalledWith({ cols: 100, rows: 30 });
});

it("reports a size the PTY refused, and sends it again on the next fit", async () => {
  const resize = vi
    .fn<XtermCallbacks["resize"]>()
    .mockRejectedValueOnce(new Error("host gone"))
    .mockResolvedValue(undefined);
  const onResizeResult = vi.fn();
  const { term } = open(resize, onResizeResult);

  term.resize(100, 30);
  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenLastCalledWith(false);
  });
  for (const observed of observedResizes) observed();
  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenLastCalledWith(true);
  });

  expect(resize.mock.calls).toEqual([
    [{ cols: 100, rows: 30 }],
    [{ cols: 100, rows: 30 }],
  ]);
});

it("fits again when the window moves to a screen of another pixel ratio", async () => {
  const resize = vi
    .fn<XtermCallbacks["resize"]>()
    .mockRejectedValueOnce(new Error("host gone"))
    .mockResolvedValue(undefined);
  const onResizeResult = vi.fn();
  const { term } = open(resize, onResizeResult);
  term.resize(100, 30);
  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenLastCalledWith(false);
  });

  moveToScreenOfRatio(1);

  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenLastCalledWith(true);
  });
  expect(resize).toHaveBeenLastCalledWith({ cols: 100, rows: 30 });
});

it("fits for a new pixel ratio in the step that reports it, so xterm draws the new cell in its next frame only", async () => {
  const resize = vi
    .fn<XtermCallbacks["resize"]>()
    .mockRejectedValueOnce(new Error("host gone"))
    .mockResolvedValue(undefined);
  const onResizeResult = vi.fn();
  const { term } = open(resize, onResizeResult);
  term.resize(100, 30);
  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenLastCalledWith(false);
  });
  vi.stubGlobal("requestAnimationFrame", () => 0);

  moveToScreenOfRatio(1);

  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenLastCalledWith(true);
  });
  expect(resize).toHaveBeenCalledTimes(2);
});

it("fits a terminal hidden while the window moved to another screen once it shows again", async () => {
  const resize = vi
    .fn<XtermCallbacks["resize"]>()
    .mockRejectedValueOnce(new Error("host gone"))
    .mockResolvedValue(undefined);
  const onResizeResult = vi.fn();
  const xterm = open(resize, onResizeResult);
  xterm.term.resize(100, 30);
  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenLastCalledWith(false);
  });
  xterm.park();

  moveToScreenOfRatio(1);
  expect(resize).toHaveBeenCalledOnce();
  xterm.unpark();

  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenLastCalledWith(true);
  });
  expect(resize).toHaveBeenLastCalledWith({ cols: 100, rows: 30 });
});

it("keeps watching the pixel ratio after the window moved once", async () => {
  const resize = vi
    .fn<XtermCallbacks["resize"]>()
    .mockRejectedValueOnce(new Error("host gone"))
    .mockRejectedValueOnce(new Error("host gone"))
    .mockResolvedValue(undefined);
  const onResizeResult = vi.fn();
  const { term } = open(resize, onResizeResult);
  term.resize(100, 30);
  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenCalledTimes(1);
  });

  moveToScreenOfRatio(1);
  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenCalledTimes(2);
  });
  moveToScreenOfRatio(2);

  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenLastCalledWith(true);
  });
  expect(resize).toHaveBeenCalledTimes(3);
});

it("stops watching the pixel ratio once disposed", () => {
  const xterm = open();
  const watching = ratioListeners.size;

  xterm.dispose();

  expect(watching).toBe(1);
  expect(ratioListeners.size).toBe(0);
});

it("ignores the answer to a size the terminal already left", async () => {
  const first = Promise.withResolvers<undefined>();
  const resize = vi
    .fn<XtermCallbacks["resize"]>()
    .mockImplementationOnce(async () => first.promise)
    .mockResolvedValue(undefined);
  const onResizeResult = vi.fn();
  const { term } = open(resize, onResizeResult);

  term.resize(100, 30);
  term.resize(120, 40);
  await vi.waitFor(() => {
    expect(onResizeResult).toHaveBeenCalledWith(true);
  });
  first.reject(new Error("late"));
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(onResizeResult.mock.calls).toEqual([[true]]);
});

const DEVICE_ATTRIBUTES = "\u001B[c";
const BACKGROUND_QUERY = "\u001B]11;?\u0007";
const COPY_HELLO = "\u001B]52;c;aGVsbG8=\u0007";

it("answers no hostile output, nor anything a snapshot asks", async () => {
  const input = vi.fn();
  const writeText = stubClipboard();
  const xterm = openWith({ input });

  await written(xterm, "\u001B]52;c;?\u0007");
  await written(xterm, "\u001B[14t\u001B[18t\u001B[21t");
  await replayed(xterm, `${DEVICE_ATTRIBUTES}${BACKGROUND_QUERY}`);

  expect(input).not.toHaveBeenCalled();
  expect(writeText).not.toHaveBeenCalled();
});

it("answers the program's own colour and device queries outside a snapshot", async () => {
  const input = vi.fn();
  const xterm = openWith({ input });

  await written(xterm, BACKGROUND_QUERY);
  await written(xterm, DEVICE_ATTRIBUTES);

  expect(input.mock.calls).toEqual([
    [expect.stringContaining("\u001B]11;rgb:")],
    [expect.stringContaining("\u001B[?")],
  ]);
});

it("forwards what the user types once a snapshot is parsed", async () => {
  const input = vi.fn();
  const xterm = openWith({ input });
  await replayed(xterm, "screen");

  xterm.term.input("x");

  expect(input).toHaveBeenCalledWith("x");
});

const QUERIES = [
  ["the primary device attributes", "\u001B[c"],
  ["the secondary device attributes", "\u001B[>c"],
  ["the status", "\u001B[5n"],
  ["the cursor position", "\u001B[6n"],
  ["the cursor position, the DEC way", "\u001B[?6n"],
  ["a mode", "\u001B[?2026$p"],
  ["the foreground", "\u001B]10;?\u0007"],
  ["the background", BACKGROUND_QUERY],
  ["the cursor colour", "\u001B]12;?\u0007"],
  ["a palette colour", "\u001B]4;1;?\u0007"],
  ["the cursor style", "\u001BP$q q\u001B\\"],
  ["the focus", "\u001B[?1004h"],
] as const;

function textareaOf({ term }: Opened): HTMLTextAreaElement {
  if (term.textarea === undefined) throw new Error("no textarea");
  return term.textarea;
}

function press(
  xterm: Opened,
  { type = "keydown", ...init }: { type?: string; [field: string]: unknown },
): void {
  textareaOf(xterm).dispatchEvent(
    new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }),
  );
}

it.each(QUERIES)(
  "answers a program that asks for %s, never the snapshot that holds the same query, whatever is typed meanwhile",
  async (_name, query) => {
    const input = vi.fn();
    const xterm = openWith({ input });
    await written(xterm, query);
    expect(input).toHaveBeenCalledOnce();
    input.mockClear();
    await written(xterm, "\u001B[?1004l");

    xterm.write(query);
    xterm.writeSnapshot(`before${query}after`);
    press(xterm, { key: "a", keyCode: 65 });
    xterm.writeSnapshot(`${query}${query}`);
    press(xterm, { key: "b", keyCode: 66 });
    await written(xterm, "");

    expect(input.mock.calls).toEqual([["a"], ["b"]]);
  },
);

it("sends at once, in order, all that is typed or pasted while a snapshot waits to be parsed", async () => {
  const input = vi.fn();
  const xterm = openWith({ input });

  xterm.writeSnapshot(`screen${DEVICE_ATTRIBUTES}`);
  press(xterm, { key: "a", keyCode: 65 });
  press(xterm, { key: "ArrowUp", keyCode: 38 });
  pasteInto(xterm, "ls -la");
  press(xterm, { key: "c", keyCode: 67, ctrlKey: true });
  press(xterm, { key: "F3", keyCode: 114, shiftKey: true });
  press(xterm, { key: "Enter", keyCode: 13 });

  const typed = [
    ["a"],
    ["\u001B[A"],
    ["ls -la"],
    ["\u0003"],
    ["\u001B[1;2R"],
    ["\r"],
  ];
  expect(input.mock.calls).toEqual(typed);
  await written(xterm, "");
  expect(input.mock.calls).toEqual(typed);
});

it("sends what an input method composes, and the letter a dead key makes, while a snapshot waits to be parsed", async () => {
  const input = vi.fn();
  const xterm = openWith({ input });
  const textarea = textareaOf(xterm);

  textarea.dispatchEvent(new CompositionEvent("compositionstart"));
  textarea.value = "日本";
  textarea.dispatchEvent(new CompositionEvent("compositionend"));
  xterm.writeSnapshot(`screen${DEVICE_ATTRIBUTES}`);
  expect(input).not.toHaveBeenCalled();
  await written(xterm, "");
  expect(input.mock.calls).toEqual([["日本"]]);

  await written(xterm, "");
  xterm.writeSnapshot(`later${DEVICE_ATTRIBUTES}`);
  press(xterm, { key: "Dead", keyCode: 219 });
  press(xterm, { key: "ê", keyCode: 69 });
  press(xterm, { type: "keypress", key: "ê", charCode: 234 });
  await written(xterm, "");

  expect(input.mock.calls).toEqual([["日本"], ["ê"]]);
});

it("sends the mouse reports of a program that asked for them while a snapshot waits to be parsed", async () => {
  const input = vi.fn();
  const xterm = openWith({ input });
  const screen = xterm.term.element?.querySelector(".xterm-screen");
  if (!(screen instanceof HTMLElement)) throw new Error("no screen");
  Object.defineProperty(screen, "offsetHeight", {
    value: xterm.term.rows * CELL_PX,
  });
  await written(xterm, "\u001B[?1000h\u001B[?1006h");

  xterm.writeSnapshot(`screen${DEVICE_ATTRIBUTES}`);
  terminals.wheelHandlers.at(-1)?.(
    new WheelEvent("wheel", { deltaY: CELL_PX, cancelable: true }),
  );
  await written(xterm, "");

  expect(input.mock.calls).toEqual([["\u001B[<65;1;1M"]]);
});

it("keeps what is typed while a snapshot waits to be parsed out of the terminal shown next", async () => {
  const view = document.createElement("div");
  document.body.append(view);
  const take = (terminalId: string) => {
    const input = vi.fn();
    const held = takeXterm(
      {
        place: "task",
        into: view,
        terminalId,
        callbacks: {
          resize: async () => undefined,
          onResizeResult: () => undefined,
          input,
          onLinkHover: () => undefined,
          onPasteUnsafe: () => undefined,
          pathLinks: () => null,
        },
      },
      (element, relayed) => {
        const xterm = createXterm(element, { ...relayed, platform: null });
        opened.push(xterm);
        return xterm;
      },
    );
    return { ...held, input };
  };
  const first = take("first");
  const term = terminals.created.at(-1);
  if (term === undefined) throw new Error("no terminal");
  const typeIn = (key: string) => {
    press({ ...first.xterm, term }, { key, keyCode: 65 });
  };

  first.xterm.writeSnapshot(`screen${DEVICE_ATTRIBUTES}`);
  typeIn("a");
  first.leave();
  typeIn("b");
  const next = take("next");
  typeIn("c");
  await written(next.xterm, "");

  expect(first.input.mock.calls).toEqual([["a"]]);
  expect(next.input.mock.calls).toEqual([["c"]]);
});

it("sends no focus report the program before had asked for once another starts, and reports again, from where the focus is, to one that asks", async () => {
  const input = vi.fn();
  const xterm = openWith({ input });
  const focus = (type: "focus" | "blur"): void => {
    xterm.term.textarea?.dispatchEvent(new FocusEvent(type));
  };
  await written(xterm, "\u001B[?1004h");
  focus("focus");
  expect(input).toHaveBeenLastCalledWith("\u001B[I");
  input.mockClear();

  xterm.forgetProgram();
  focus("blur");
  focus("focus");
  await written(xterm, "");
  focus("blur");
  focus("focus");

  expect(input).not.toHaveBeenCalled();

  await written(xterm, "\u001B[?1004h");
  focus("blur");
  focus("focus");

  expect(input.mock.calls).toEqual([["\u001B[I"], ["\u001B[O"], ["\u001B[I"]]);
});

it("copies what the program sends", async () => {
  const writeText = stubClipboard();
  const xterm = openWith({});

  await written(xterm, COPY_HELLO);

  expect(writeText).toHaveBeenCalledWith("hello");
});

it("copies only the last text of the sequences one output holds", async () => {
  const writeText = stubClipboard();
  const xterm = openWith({});

  await written(
    xterm,
    "\u001B]52;c;YQ==\u0007\u001B]52;c;Yg==\u0007\u001B]52;c;Yw==\u0007",
  );

  await vi.waitFor(() => {
    expect(writeText.mock.calls).toEqual([["c"]]);
  });
});

it("never copies what a snapshot replays", async () => {
  const writeText = stubClipboard();
  const xterm = openWith({});

  await replayed(xterm, COPY_HELLO);

  expect(writeText).not.toHaveBeenCalled();
});

it("pastes one line straight to the program", () => {
  const input = vi.fn();
  const xterm = openWith({ input });

  const event = pasteInto(xterm, "ls -la");

  expect(event.defaultPrevented).toBe(true);
  expect(input.mock.calls).toEqual([["ls -la"]]);
});

it("asks before pasting several lines the program did not ask to bracket", () => {
  const input = vi.fn();
  const onPasteUnsafe = vi.fn<XtermCallbacks["onPasteUnsafe"]>();
  const xterm = openWith({ input, onPasteUnsafe });

  pasteInto(xterm, "one\ntwo");

  expect(input).not.toHaveBeenCalled();
  expect(onPasteUnsafe).toHaveBeenCalledWith(
    [{ text: "one" }, { control: "LF", breaks: true }, { text: "two" }],
    expect.any(Function),
  );
  onPasteUnsafe.mock.calls[0]?.[1]();
  expect(input.mock.calls).toEqual([["one\rtwo"]]);
});

it("asks before pasting an escape, shows it named, and pastes it made visible", () => {
  const input = vi.fn();
  const onPasteUnsafe = vi.fn<XtermCallbacks["onPasteUnsafe"]>();
  const xterm = openWith({ input, onPasteUnsafe });

  pasteInto(xterm, "ls \u001B[31mred");

  expect(input).not.toHaveBeenCalled();
  expect(onPasteUnsafe).toHaveBeenCalledWith(
    [{ text: "ls " }, { control: "ESC", breaks: false }, { text: "[31mred" }],
    expect.any(Function),
  );
  onPasteUnsafe.mock.calls[0]?.[1]();
  expect(input.mock.calls).toEqual([["ls ␛[31mred"]]);
});

it("sends a confirmed paste even while a snapshot replays", () => {
  const input = vi.fn();
  const onPasteUnsafe = vi.fn<XtermCallbacks["onPasteUnsafe"]>();
  const xterm = openWith({ input, onPasteUnsafe });
  pasteInto(xterm, "one\ntwo");

  xterm.writeSnapshot("screen");
  onPasteUnsafe.mock.calls[0]?.[1]();

  expect(input.mock.calls).toEqual([["one\rtwo"]]);
});

it("pastes several lines at once inside bracketed paste", async () => {
  const input = vi.fn();
  const onPasteUnsafe = vi.fn();
  const xterm = openWith({ input, onPasteUnsafe });
  await written(xterm, "\u001B[?2004h");

  pasteInto(xterm, "one\ntwo\u001B[201~");

  expect(onPasteUnsafe).not.toHaveBeenCalled();
  expect(input.mock.calls).toEqual([["\u001B[200~one\rtwo␛[201~\u001B[201~"]]);
});

async function plainLinksOnRow(row: number): Promise<ILink[]> {
  const links = await Promise.all(
    terminals.linkProviders.map(
      async (provider) =>
        new Promise<ILink[]>((resolve) => {
          provider.provideLinks(row, (found) => {
            resolve(found ?? []);
          });
        }),
    ),
  );
  return links.flat();
}

it("links the paths of the worktree it is given, and opens them through its caller", async () => {
  const onPathOpen = vi.fn();
  const xterm = openWith({
    pathLinks: () => ({ root: "/w/fix-login", open: onPathOpen }),
    platform: "darwin",
  });
  await written(xterm, "see src/a.ts:3\r\n");

  const [link] = await plainLinksOnRow(1);
  link?.activate(new MouseEvent("click", { metaKey: true }), link.text);

  expect(onPathOpen).toHaveBeenCalledExactlyOnceWith({
    path: "src/a.ts",
    line: 3,
    column: null,
  });
});

it("links the web addresses it prints and the ones the program marks, for the platform it runs on", async () => {
  const windowOpen = vi.fn();
  vi.stubGlobal("open", windowOpen);
  const onLinkHover = vi.fn();
  const xterm = openWith({ onLinkHover, platform: "darwin" });
  await written(xterm, "see https://example.com/plain\r\n");

  const [link] = await plainLinksOnRow(1);
  link?.hover?.(new MouseEvent("mousemove"), link.text);
  link?.activate(new MouseEvent("click"), link.text);
  link?.activate(new MouseEvent("click", { metaKey: true }), link.text);
  xterm.term.options.linkHandler?.leave?.(
    new MouseEvent("mouseleave"),
    "https://example.com",
    { start: { x: 1, y: 1 }, end: { x: 5, y: 1 } },
  );

  expect(onLinkHover.mock.calls).toEqual([
    [expect.objectContaining({ kind: "web", host: "example.com" })],
    [undefined],
  ]);
  expect(windowOpen.mock.calls).toEqual([
    ["https://example.com/plain", "_blank", "noopener"],
  ]);
});

it("sends nothing for a paste with neither text nor image", () => {
  const input = vi.fn();
  const onPasteUnsafe = vi.fn();
  const xterm = openWith({ input, onPasteUnsafe });

  const event = pasteInto(xterm, "");

  expect(event.defaultPrevented).toBe(true);
  expect(input).not.toHaveBeenCalled();
  expect(onPasteUnsafe).not.toHaveBeenCalled();
});

it("sends Ctrl+V for a paste that holds only an image, so claude reads it from the clipboard", () => {
  const input = vi.fn();
  const onPasteUnsafe = vi.fn();
  const xterm = openWith({ input, onPasteUnsafe });

  const event = pasteInto(xterm, { text: "", types: ["image/png"] });

  expect(event.defaultPrevented).toBe(true);
  expect(input.mock.calls).toEqual([["\u0016"]]);
  expect(onPasteUnsafe).not.toHaveBeenCalled();
});

it("sends Ctrl+V for an image pasted while a snapshot replays", () => {
  const input = vi.fn();
  const xterm = openWith({ input });

  xterm.writeSnapshot("screen");
  pasteInto(xterm, { text: "", types: ["image/png"] });

  expect(input.mock.calls).toEqual([["\u0016"]]);
});

it("pastes the text of a clipboard that also holds an image", () => {
  const input = vi.fn();
  const xterm = openWith({ input });

  pasteInto(xterm, { text: "caption", types: ["text/plain", "image/png"] });

  expect(input.mock.calls).toEqual([["caption"]]);
});

it("sends nothing for a paste that holds only a file that is not an image", () => {
  const input = vi.fn();
  const xterm = openWith({ input });

  pasteInto(xterm, { text: "", types: ["application/pdf"] });

  expect(input).not.toHaveBeenCalled();
});

it("survives a clipboard that refuses the write", async () => {
  const writeText = stubClipboard();
  writeText.mockRejectedValueOnce(new Error("not focused"));
  const xterm = openWith({});

  await written(xterm, COPY_HELLO);
  await vi.waitFor(() => {
    expect(writeText).toHaveBeenCalledOnce();
  });
  await written(xterm, COPY_HELLO);

  await vi.waitFor(() => {
    expect(writeText).toHaveBeenCalledTimes(2);
  });
});

it("finds a text on the screen, counts the matches and moves between them", async () => {
  brand.rgba = [0, 0, 255, 255];
  document.documentElement.style.setProperty("--brand", "brand");
  onTestFinished(() => {
    brand.rgba = undefined;
    document.documentElement.style.removeProperty("--brand");
  });
  const onFindResults = vi.fn();
  const xterm = openWith({ onFindResults });
  await written(xterm, "alpha beta\r\nalpha gamma\r\nalpha");

  xterm.find("alpha", 0);
  expect(onFindResults).toHaveBeenLastCalledWith({ current: 1, total: 3 });
  xterm.find("alpha", 1);
  expect(onFindResults).toHaveBeenLastCalledWith({ current: 2, total: 3 });
  xterm.find("alpha", -1);
  expect(onFindResults).toHaveBeenLastCalledWith({ current: 1, total: 3 });
  xterm.find("zeta", 0);
  expect(onFindResults).toHaveBeenLastCalledWith({ current: 0, total: 0 });
  xterm.find("", 0);
  expect(onFindResults).toHaveBeenLastCalledWith({ current: 0, total: 0 });
});

it("sends a program that asked for SGR mouse reports one wheel report per line scrolled, trackpad steps added up, and leaves pixel reports to xterm", async () => {
  const input = vi.fn();
  const xterm = openWith({ input });
  const screen = xterm.term.element?.querySelector(".xterm-screen");
  if (!(screen instanceof HTMLElement)) throw new Error("no screen");
  Object.defineProperty(screen, "offsetHeight", {
    value: xterm.term.rows * 20,
  });
  Object.defineProperty(screen, "offsetWidth", {
    value: xterm.term.cols * 10,
  });
  const handler = terminals.wheelHandlers.at(-1);
  const scroll = (deltaY: number) =>
    handler?.(new WheelEvent("wheel", { deltaY, cancelable: true }));

  await written(xterm, "\u001B[?1000h\u001B[?1006h");
  for (const _ of [1, 2, 3, 4, 5]) scroll(-5);
  scroll(45);

  expect(input.mock.calls.flat()).toEqual([
    "\u001B[<64;1;1M",
    "\u001B[<65;1;1M\u001B[<65;1;1M",
  ]);

  input.mockClear();
  await written(xterm, "\u001B[?1016h");
  expect(scroll(45)).toBe(true);
  await written(xterm, "\u001B[?1016l");
  expect(scroll(45)).toBe(false);

  input.mockClear();
  await written(xterm, "\u001Bc\u001B[?1000h");
  expect(scroll(45)).toBe(true);
  expect(input).not.toHaveBeenCalled();
});
