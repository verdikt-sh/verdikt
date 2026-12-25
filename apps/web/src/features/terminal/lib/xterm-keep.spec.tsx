import { afterEach, expect, it, vi } from "vitest";

import type {
  Xterm,
  XtermCallbacks,
} from "~/features/terminal/lib/xterm-factory";
import type * as XtermKeep from "~/features/terminal/lib/xterm-keep";

type FakeXterm = Xterm & {
  element: HTMLElement;
  callbacks: XtermCallbacks;
  parked: boolean;
  disposed: boolean;
  webglReleased: boolean;
  shelved: boolean;
  cursorHidden: boolean;
  writtenOnly: boolean;
  programsForgotten: number;
  written: string[];
  heightAtCreation: string;
};

const KEPT_XTERMS = 8;
const HOVERED = {
  kind: "web",
  scheme: "https://",
  host: "example.com",
  rest: "",
  lookalike: false,
  opensWith: "⌘",
  place: { left: 0, top: 0, height: 17 },
} as const;

const made: FakeXterm[] = [];

function create(element: HTMLElement, callbacks: XtermCallbacks): Xterm {
  const xterm: FakeXterm = {
    element,
    callbacks,
    parked: false,
    disposed: false,
    webglReleased: false,
    shelved: false,
    cursorHidden: false,
    writtenOnly: false,
    programsForgotten: 0,
    written: [],
    heightAtCreation: element.style.height,
    forgetProgram: () => {
      xterm.programsForgotten += 1;
    },
    write: (text) => {
      xterm.written.push(text);
    },
    writeSnapshot: vi.fn(),
    focus: vi.fn(),
    find: vi.fn(),
    stopFind: vi.fn(),
    grid: () => ({ cols: 89, rows: 44 }),
    park: () => {
      xterm.parked = true;
    },
    unpark: () => {
      xterm.parked = false;
      xterm.webglReleased = false;
    },
    releaseWebgl: () => {
      xterm.webglReleased = true;
    },
    shelve: () => {
      xterm.shelved = true;
    },
    unshelve: () => {
      xterm.shelved = false;
    },
    hideCursor: (hidden) => {
      xterm.cursorHidden = hidden;
    },
    showWrittenOnly: (only) => {
      xterm.writtenOnly = only;
    },
    whenDrawn: () => () => undefined,
    dispose: () => {
      xterm.disposed = true;
    },
  };
  made.push(xterm);
  return xterm;
}

function listeners(shiftEnter: string | null = null) {
  const pathLinks = { root: "/w/fix-login", open: vi.fn() };
  return {
    resize: vi.fn(async () => undefined),
    onResizeResult: vi.fn(),
    input: vi.fn(),
    onLinkHover: vi.fn(),
    onPasteUnsafe: vi.fn(),
    pathLinks: () => pathLinks,
    shiftEnter: () => shiftEnter,
  };
}

function container(): HTMLElement {
  const element = document.createElement("div");
  document.body.append(element);
  return element;
}

async function freshKeep(): Promise<typeof XtermKeep> {
  vi.resetModules();
  return import("~/features/terminal/lib/xterm-keep");
}

function shown(
  keep: typeof XtermKeep,
  {
    place,
    into = container(),
    terminalId = "t1",
  }: { place: string; into?: HTMLElement; terminalId?: string },
): XtermKeep.HeldXterm {
  return keep.takeXterm(
    { place, into, terminalId, callbacks: listeners() },
    create,
  );
}

function onShelf(element: HTMLElement | undefined): boolean {
  const shelf = element?.parentElement;
  return (
    shelf?.isConnected === true &&
    shelf.dataset.keptXterms !== undefined &&
    shelf.inert &&
    shelf.getAttribute("aria-hidden") === "true" &&
    shelf.style.visibility === "hidden"
  );
}

afterEach(() => {
  made.length = 0;
  document.body.replaceChildren();
});

it("opens one xterm per place, in an element of its own put in the view", async () => {
  const keep = await freshKeep();
  const view = container();

  const first = shown(keep, { place: "a", into: view });

  expect(made).toHaveLength(1);
  expect(first.xterm).toBe(made[0]);
  expect(made[0]?.element.parentElement).toBe(view);
});

it("gives back the same xterm in the same element when its place is shown again, ready to render", async () => {
  const keep = await freshKeep();
  const first = shown(keep, { place: "a" });
  first.leave();
  expect(made[0]?.parked).toBe(true);
  expect(onShelf(made[0]?.element)).toBe(true);

  const view = container();
  const again = shown(keep, { place: "a", into: view });

  expect(made).toHaveLength(1);
  expect(again.xterm).toBe(first.xterm);
  expect(made[0]?.element.parentElement).toBe(view);
  expect(made[0]?.parked).toBe(false);
});

it("lets an xterm on the shelf give up its drawing buffer, and takes it back before it is shown again", async () => {
  const keep = await freshKeep();
  const first = shown(keep, { place: "a" });
  expect(made[0]?.shelved).toBe(false);

  first.leave();
  expect(made[0]?.shelved).toBe(true);

  shown(keep, { place: "a" });
  expect(made[0]?.shelved).toBe(false);
});

it("keeps a hidden xterm in the page, out of sight and out of reach, until it is freed", async () => {
  const keep = await freshKeep();
  for (let index = 0; index <= KEPT_XTERMS; index += 1) {
    shown(keep, { place: `place-${index}` }).leave();
  }

  expect(made[0]?.element.isConnected).toBe(false);
  expect(made.slice(1).every((xterm) => onShelf(xterm.element))).toBe(true);
});

it("tells the xterm of a place to forget its program when another terminal takes it, never when the same one comes back", async () => {
  const keep = await freshKeep();
  shown(keep, { place: "s1", terminalId: "t1" }).leave();
  shown(keep, { place: "s1", terminalId: "t1" }).leave();

  expect(made[0]?.programsForgotten).toBe(0);

  shown(keep, { place: "s1", terminalId: "t2" });

  expect(made).toHaveLength(1);
  expect(made[0]?.programsForgotten).toBe(1);
});

it("passes the xterm's calls to whoever shows it, and to nobody while it is kept", async () => {
  const keep = await freshKeep();
  const first = listeners();
  keep
    .takeXterm(
      { terminalId: "t1", place: "a", into: container(), callbacks: first },
      create,
    )
    .leave();
  made[0]?.callbacks.input("pwd");
  made[0]?.callbacks.onLinkHover(undefined);
  made[0]?.callbacks.onResizeResult(true);
  made[0]?.callbacks.onPasteUnsafe(
    [{ control: "ESC", breaks: false }],
    () => undefined,
  );
  expect(made[0]?.callbacks.pathLinks()).toBeNull();
  expect(made[0]?.callbacks.shiftEnter?.()).toBeNull();
  await expect(
    made[0]?.callbacks.resize({ cols: 80, rows: 24 }),
  ).resolves.toBeUndefined();
  expect(first.input).not.toHaveBeenCalled();

  const second = listeners("\u001B\r");
  keep.takeXterm(
    { terminalId: "t1", place: "a", into: container(), callbacks: second },
    create,
  );
  made[0]?.callbacks.input("ls");
  made[0]?.callbacks.onLinkHover(HOVERED);
  made[0]?.callbacks.onResizeResult(false);
  const paste = vi.fn();
  made[0]?.callbacks.onPasteUnsafe(
    [{ text: "rm" }, { control: "LF", breaks: true }],
    paste,
  );
  await made[0]?.callbacks.resize({ cols: 100, rows: 30 });
  expect(made[0]?.callbacks.pathLinks()).toBe(second.pathLinks());
  expect(made[0]?.callbacks.shiftEnter?.()).toBe("\u001B\r");
  expect(second.input).toHaveBeenCalledWith("ls");
  expect(second.onLinkHover).toHaveBeenCalledWith(HOVERED);
  expect(second.onResizeResult).toHaveBeenCalledWith(false);
  expect(second.onPasteUnsafe).toHaveBeenCalledExactlyOnceWith(
    [{ text: "rm" }, { control: "LF", breaks: true }],
    paste,
  );
  expect(second.resize).toHaveBeenCalledWith({ cols: 100, rows: 30 });
});

it("frees the xterm seen longest ago once more than 8 are kept", async () => {
  const keep = await freshKeep();
  for (let index = 0; index <= KEPT_XTERMS; index += 1) {
    shown(keep, { place: `place-${index}` }).leave();
  }

  expect(made.map((xterm) => xterm.disposed)).toEqual([
    true,
    ...Array.from({ length: KEPT_XTERMS }, () => false),
  ]);
  shown(keep, { place: "place-0" });
  expect(made).toHaveLength(KEPT_XTERMS + 2);
});

it("counts the place seen again as the most recent, and never frees one on screen", async () => {
  const keep = await freshKeep();
  shown(keep, { place: "shown" });
  for (let index = 0; index < KEPT_XTERMS; index += 1) {
    shown(keep, { place: `place-${index}` }).leave();
  }
  shown(keep, { place: "place-0" }).leave();
  shown(keep, { place: "extra" }).leave();

  expect(made[0]?.disposed).toBe(false);
  expect(made[1]?.disposed).toBe(false);
  expect(made[2]?.disposed).toBe(true);
});

it("keeps WebGL on the two places hidden last, and lets the older ones release it", async () => {
  const keep = await freshKeep();
  for (const place of ["a", "b", "c", "d"]) {
    shown(keep, { place }).leave();
  }

  expect(made.map((xterm) => xterm.webglReleased)).toEqual([
    true,
    true,
    false,
    false,
  ]);
  shown(keep, { place: "a" });
  expect(made[0]?.webglReleased).toBe(false);
});

it("shows the last screen of a kept place, still, without its cursor and clipped under what it wrote, then puts it back", async () => {
  const keep = await freshKeep();
  shown(keep, { place: "a" }).leave();
  const view = container();

  const hide = keep.showKeptXterm({ place: "a", into: view });

  expect(made[0]?.element.parentElement).toBe(view);
  expect(made[0]?.parked).toBe(true);
  expect(made[0]?.cursorHidden).toBe(true);
  expect(made[0]?.writtenOnly).toBe(true);
  expect(made[0]?.shelved).toBe(false);
  hide();
  expect(onShelf(made[0]?.element)).toBe(true);
  expect(made[0]?.cursorHidden).toBe(false);
  expect(made[0]?.writtenOnly).toBe(false);
  expect(made[0]?.shelved).toBe(true);
});

it("counts a last screen shown as seen, so a resumed session finds its xterm after eight others", async () => {
  const keep = await freshKeep();
  shown(keep, { place: "off" }).leave();
  for (let index = 0; index < KEPT_XTERMS - 1; index += 1) {
    shown(keep, { place: `place-${index}` }).leave();
  }

  const hide = keep.showKeptXterm({ place: "off", into: container() });
  shown(keep, { place: "another" }).leave();
  hide();
  shown(keep, { place: "one-more" }).leave();
  const resumed = shown(keep, { place: "off" });

  expect(resumed.xterm).toBe(made[0]);
  expect(made[0]?.disposed).toBe(false);
});

it("lets a terminal take the screen a last screen shows, whatever order the two let go", async () => {
  const keep = await freshKeep();
  shown(keep, { place: "a" }).leave();
  const hide = keep.showKeptXterm({ place: "a", into: container() });
  const live = container();

  shown(keep, { place: "a", into: live });
  hide();

  expect(made[0]?.element.parentElement).toBe(live);
  expect(made[0]?.parked).toBe(false);
  expect(made[0]?.cursorHidden).toBe(false);
  expect(made[0]?.writtenOnly).toBe(false);
  expect(made).toHaveLength(1);
});

it("ignores the leave of a view that no longer holds the xterm", async () => {
  const keep = await freshKeep();
  const first = shown(keep, { place: "a" });
  const live = container();
  shown(keep, { place: "a", into: live });

  first.leave();

  expect(made[0]?.element.parentElement).toBe(live);
  expect(made[0]?.parked).toBe(false);
});

it("shows nothing for a place it keeps nothing of, or one already on screen", async () => {
  const keep = await freshKeep();
  const view = container();
  keep.showKeptXterm({ place: "none", into: view })();
  expect(view.childElementCount).toBe(0);

  const live = container();
  shown(keep, { place: "a", into: live });
  keep.showKeptXterm({ place: "a", into: view })();
  expect(made[0]?.element.parentElement).toBe(live);
});

it("tells the size of the xterm kept for a place, and nothing for a place it keeps none for", async () => {
  const keep = await freshKeep();
  shown(keep, { place: "s1" }).leave();

  expect(keep.keptGrid("s1")).toEqual({ cols: 89, rows: 44 });
  expect(keep.keptGrid("s2")).toBeNull();
});

it("keeps the last screen the host kept of a place it keeps nothing of, written into an xterm of its own, then shows it like any last screen", async () => {
  const keep = await freshKeep();
  const view = container();

  keep.keepLastScreen(
    { place: "s1", into: view, screen: "Done.", height: 600 },
    create,
  );
  const hide = keep.showKeptXterm({ place: "s1", into: view });

  expect(keep.hasKeptXterm("s1")).toBe(true);
  expect(made).toHaveLength(1);
  expect(made[0]?.written).toEqual(["Done."]);
  expect(made[0]?.element.parentElement).toBe(view);
  expect(made[0]?.parked).toBe(true);
  expect(made[0]?.cursorHidden).toBe(true);
  expect(made[0]?.writtenOnly).toBe(true);
  hide();
  expect(onShelf(made[0]?.element)).toBe(true);
});

it("tells a terminal that takes a last screen the host kept to forget the program that wrote it", async () => {
  const keep = await freshKeep();
  keep.keepLastScreen(
    { place: "s1", into: container(), screen: "Done.", height: 600 },
    create,
  );

  const resumed = shown(keep, { place: "s1" });

  expect(resumed.xterm).toBe(made[0]);
  expect(made[0]?.programsForgotten).toBe(1);
  expect(made[0]?.parked).toBe(false);
});

it("keeps no last screen from the host over the xterm a place already has", async () => {
  const keep = await freshKeep();
  shown(keep, { place: "s1" }).leave();

  keep.keepLastScreen(
    { place: "s1", into: container(), screen: "older", height: 600 },
    create,
  );

  expect(made).toHaveLength(1);
  expect(made[0]?.written).toEqual([]);
  expect(keep.hasKeptXterm("s2")).toBe(false);
});

it("sets the last screen of a place aside for the terminal that opens there, shows it over that one, and frees it once forgotten", async () => {
  const keep = await freshKeep();
  const view = container();
  shown(keep, { place: "s1" }).leave();

  keep.setLastAside({ place: "s1", terminalId: "t2" });
  const resumed = shown(keep, { place: "s1", terminalId: "t2" });
  keep.showKeptXterm({ place: keep.lastPlaceOf("s1"), into: view });

  expect(resumed.xterm).toBe(made[1]);
  expect(made[0]?.element.parentElement).toBe(view);
  expect(made[0]?.programsForgotten).toBe(0);

  keep.forgetLast("s1");

  expect(made[0]?.disposed).toBe(true);
  expect(made[0]?.element.isConnected).toBe(false);
  expect(made[1]?.disposed).toBe(false);
  expect(keep.hasKeptXterm("s1")).toBe(true);
});

it("has a last screen from the one it keeps of an earlier terminal, before and after it sets it aside, and none from the terminal itself", async () => {
  const keep = await freshKeep();
  expect(keep.hasLast({ place: "s1", terminalId: "t2" })).toBe(false);

  shown(keep, { place: "s1" }).leave();
  expect(keep.hasLast({ place: "s1", terminalId: "t1" })).toBe(false);
  expect(keep.hasLast({ place: "s1", terminalId: "t2" })).toBe(true);

  keep.setLastAside({ place: "s1", terminalId: "t2" });
  shown(keep, { place: "s1", terminalId: "t2" });
  expect(keep.hasLast({ place: "s1", terminalId: "t2" })).toBe(true);
});

it("sets aside neither the screen of the terminal itself, nor one on screen", async () => {
  const keep = await freshKeep();
  const view = shown(keep, { place: "s1" });

  keep.setLastAside({ place: "s1", terminalId: "t2" });
  view.leave();
  keep.setLastAside({ place: "s1", terminalId: "t1" });

  expect(keep.hasKeptXterm("s1")).toBe(true);
  expect(keep.hasKeptXterm(keep.lastPlaceOf("s1"))).toBe(false);
});

it("sizes the xterm of a last screen the host kept to the terminal area before it parks it, so the screen keeps the area's rows once shown", async () => {
  const keep = await freshKeep();
  const view = container();

  keep.keepLastScreen(
    { place: "s1", into: view, screen: "Done.", height: 600 },
    create,
  );
  keep.showKeptXterm({ place: "s1", into: view });

  expect(made[0]?.heightAtCreation).toBe("600px");
  expect(made[0]?.element.style.height).toBe("100%");
  expect(made[0]?.parked).toBe(true);
});
