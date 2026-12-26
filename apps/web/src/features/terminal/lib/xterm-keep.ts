import type { TerminalSize } from "@repo/sdk";

import type {
  Xterm,
  XtermCallbacks,
} from "~/features/terminal/lib/xterm-factory";

const KEPT_XTERMS = 8;
const HIDDEN_WITH_WEBGL = 2;

export type HeldXterm = {
  xterm: Xterm;
  leave: () => void;
};

type Entry = {
  element: HTMLElement;
  xterm: Xterm;
  target: { current: XtermCallbacks | null };
  holder: object | null;
  terminalId: string;
};

type Showing = { place: string; into: HTMLElement };

type Taking = Showing & { terminalId: string; callbacks: XtermCallbacks };

const kept = new Map<string, Entry>();

let shelfElement: HTMLElement | null = null;

function shelf(): HTMLElement {
  if (shelfElement?.isConnected === true) {
    return shelfElement;
  }
  const element = document.createElement("div");
  element.dataset.keptXterms = "";
  element.setAttribute("aria-hidden", "true");
  element.inert = true;
  Object.assign(element.style, {
    position: "fixed",
    inset: "0",
    visibility: "hidden",
    pointerEvents: "none",
    overflow: "hidden",
    zIndex: "-1",
  });
  document.body.append(element);
  shelfElement = element;
  return element;
}

function relayTo(target: { current: XtermCallbacks | null }): XtermCallbacks {
  return {
    resize: (grid) => target.current?.resize(grid) ?? Promise.resolve(),
    onResizeResult: (accepted) => {
      target.current?.onResizeResult(accepted);
    },
    input: (data) => {
      target.current?.input(data);
    },
    onLinkHover: (link) => {
      target.current?.onLinkHover(link);
    },
    onPasteUnsafe: (shown, paste) => {
      target.current?.onPasteUnsafe(shown, paste);
    },
    onFindResults: (results) => {
      target.current?.onFindResults?.(results);
    },
    pathLinks: () => target.current?.pathLinks() ?? null,
    shiftEnter: () => target.current?.shiftEnter?.() ?? null,
    keymap: () => target.current?.keymap?.() ?? null,
  };
}

function filling(): HTMLElement {
  const element = document.createElement("div");
  element.style.width = "100%";
  element.style.height = "100%";
  return element;
}

function seen(place: string, entry: Entry): void {
  kept.delete(place);
  kept.set(place, entry);
}

function hidden(): [string, Entry][] {
  return [...kept].filter(([, entry]) => entry.holder === null);
}

function free({ xterm, element }: Entry): void {
  xterm.dispose();
  element.remove();
}

function settle(): void {
  const resting = hidden();
  const freed = Math.max(0, resting.length - KEPT_XTERMS);
  for (const [place, entry] of resting.slice(0, freed)) {
    kept.delete(place);
    free(entry);
  }
  for (const [, entry] of resting.slice(
    freed,
    Math.max(freed, resting.length - HIDDEN_WITH_WEBGL),
  )) {
    entry.xterm.releaseWebgl();
  }
}

function entryOf(
  { place, into, terminalId, callbacks }: Taking,
  create: (element: HTMLElement, callbacks: XtermCallbacks) => Xterm,
): Entry {
  const known = kept.get(place);
  if (known !== undefined) {
    seen(place, known);
    into.append(known.element);
    known.xterm.unshelve();
    known.xterm.hideCursor(false);
    known.xterm.showWrittenOnly(false);
    known.xterm.unpark();
    known.target.current = callbacks;
    if (known.terminalId !== terminalId) {
      known.terminalId = terminalId;
      known.xterm.forgetProgram();
    }
    return known;
  }
  const element = filling();
  into.append(element);
  const target = { current: callbacks };
  const entry: Entry = {
    element,
    xterm: create(element, relayTo(target)),
    target,
    holder: null,
    terminalId,
  };
  kept.set(place, entry);
  return entry;
}

function heldBy(
  { place, entry }: { place: string; entry: Entry },
  holder: object,
): boolean {
  return kept.get(place) === entry && entry.holder === holder;
}

export function takeXterm(
  taking: Taking,
  create: (element: HTMLElement, callbacks: XtermCallbacks) => Xterm,
): HeldXterm {
  const entry = entryOf(taking, create);
  const holder = {};
  entry.holder = holder;
  return {
    xterm: entry.xterm,
    leave: () => {
      if (!heldBy({ place: taking.place, entry }, holder)) {
        return;
      }
      entry.holder = null;
      entry.target.current = null;
      entry.xterm.park();
      shelf().append(entry.element);
      entry.xterm.shelve();
      seen(taking.place, entry);
      settle();
    },
  };
}

export function showKeptXterm({ place, into }: Showing): () => void {
  const entry = kept.get(place);
  if (entry === undefined || entry.holder !== null) {
    return () => undefined;
  }
  const holder = {};
  entry.holder = holder;
  seen(place, entry);
  entry.xterm.hideCursor(true);
  into.append(entry.element);
  entry.xterm.showWrittenOnly(true);
  entry.xterm.unshelve();
  return () => {
    if (!heldBy({ place, entry }, holder)) {
      return;
    }
    entry.holder = null;
    entry.xterm.hideCursor(false);
    entry.xterm.showWrittenOnly(false);
    shelf().append(entry.element);
    entry.xterm.shelve();
  };
}

export function hasKeptXterm(place: string): boolean {
  return kept.has(place);
}

export function keepLastScreen(
  { place, into, screen, height }: Showing & { screen: string; height: number },
  create: (element: HTMLElement, callbacks: XtermCallbacks) => Xterm,
): void {
  if (kept.has(place)) {
    return;
  }
  const element = filling();
  element.style.height = `${height}px`;
  into.append(element);
  const target = { current: null };
  const xterm = create(element, relayTo(target));
  xterm.write(screen);
  xterm.park();
  element.style.height = "100%";
  kept.set(place, { element, xterm, target, holder: null, terminalId: "" });
  settle();
}

export function lastPlaceOf(place: string): string {
  return `${place}:last`;
}

export function setLastAside({
  place,
  terminalId,
}: {
  place: string;
  terminalId: string;
}): void {
  const entry = kept.get(place);
  if (
    entry === undefined ||
    entry.holder !== null ||
    entry.terminalId === terminalId
  ) {
    return;
  }
  forgetLast(place);
  kept.delete(place);
  kept.set(lastPlaceOf(place), entry);
}

export function hasLast({
  place,
  terminalId,
}: {
  place: string;
  terminalId: string;
}): boolean {
  const entry = kept.get(place);
  return (
    kept.has(lastPlaceOf(place)) ||
    (entry !== undefined && entry.terminalId !== terminalId)
  );
}

export function forgetLast(place: string): void {
  const entry = kept.get(lastPlaceOf(place));
  if (entry !== undefined) {
    kept.delete(lastPlaceOf(place));
    free(entry);
  }
}

export function keptGrid(place: string): TerminalSize | null {
  return kept.get(place)?.xterm.grid() ?? null;
}
