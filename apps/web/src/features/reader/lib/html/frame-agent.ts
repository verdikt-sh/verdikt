export type ToFrame =
  | { type: "find"; query: string; move: 0 | 1 | -1 }
  | { type: "zoomed"; zoomed: boolean }
  | { type: "shown"; shown: boolean }
  | { type: "scroll"; x: number; y: number };

export type FromFrame =
  | { type: "loaded" }
  | { type: "scrolled"; x: number; y: number }
  | { type: "found"; total: number; current: number }
  | { type: "key"; key: "Escape" }
  | { type: "pinch"; x: number; y: number; deltaY: number; pinch: boolean }
  | { type: "pan"; x: number; y: number };

export type RestorePoint = { x: number; y: number };

export function frameAgent(restore: RestorePoint | null = null): void {
  const OTHERS = "reader-find";
  const CURRENT = "reader-find-current";
  const HIDDEN = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD)$/;
  const target = parent;
  let query = "";
  let ranges: Range[] = [];
  let current = -1;

  const style = document.createElement("style");
  style.textContent =
    "::highlight(reader-find){background-color:Mark;color:MarkText}" +
    "::highlight(reader-find-current){background-color:Highlight;color:HighlightText}";
  document.documentElement.append(style);

  const tell = (message: unknown) => {
    target.postMessage(message, "*");
  };

  const skipped = (element: Element) =>
    HIDDEN.test(element.tagName) ||
    element.hasAttribute("hidden") ||
    getComputedStyle(element).display === "none";

  const collect = (needle: string): Range[] => {
    const found: Range[] = [];
    if (needle === "" || document.body === null) return found;
    const marks: { node: Text; offset: number }[] = [];
    let text = "";
    let broken = false;
    const visit = (element: Element, kept: boolean) => {
      for (const child of element.childNodes) {
        if (child instanceof Text) {
          const data = child.data;
          for (let offset = 0; offset < data.length; offset += 1) {
            const character = data.charAt(offset);
            const space = /\s/.test(character);
            if (broken && text !== "" && !text.endsWith("\n")) {
              text += "\n";
              marks.push({ node: child, offset });
            }
            broken = false;
            if (kept || !space) {
              text +=
                character.toLowerCase().length === 1
                  ? character.toLowerCase()
                  : character;
              marks.push({ node: child, offset });
            } else if (text !== "" && !/\s$/.test(text)) {
              text += " ";
              marks.push({ node: child, offset });
            }
          }
        } else if (child instanceof Element && !skipped(child)) {
          const display = getComputedStyle(child).display;
          const block = !display.startsWith("inline");
          if (block) broken = true;
          visit(
            child,
            kept ||
              /^(pre|pre-wrap|break-spaces)$/.test(
                getComputedStyle(child).whiteSpace,
              ),
          );
          if (block) broken = true;
        }
      }
    };
    visit(document.body, false);
    for (
      let at = text.indexOf(needle);
      at !== -1;
      at = text.indexOf(needle, at + needle.length)
    ) {
      const first = marks[at];
      const last = marks[at + needle.length - 1];
      if (first === undefined || last === undefined) continue;
      const range = document.createRange();
      range.setStart(first.node, first.offset);
      range.setEnd(last.node, last.offset + 1);
      found.push(range);
    }
    return found;
  };

  const paint = () => {
    if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
    const others = ranges.filter((_, index) => index !== current);
    const shown = ranges[current];
    if (others.length === 0) CSS.highlights.delete(OTHERS);
    else CSS.highlights.set(OTHERS, new Highlight(...others));
    if (shown === undefined) CSS.highlights.delete(CURRENT);
    else CSS.highlights.set(CURRENT, new Highlight(shown));
  };

  const report = () => {
    tell({
      type: "found",
      total: ranges.length,
      current: current === -1 ? 0 : current + 1,
    });
  };

  const reveal = () => {
    const shown = ranges[current];
    if (shown === undefined) return;
    shown.startContainer.parentElement?.scrollIntoView({
      block: "center",
      inline: "nearest",
    });
  };

  const firstOnScreen = () => {
    const index = ranges.findIndex(
      (range) => range.getBoundingClientRect().bottom >= 0,
    );
    return index === -1 ? 0 : index;
  };

  const search = (next: string, move: number) => {
    const needle = next.trim().replace(/\s+/g, " ").toLowerCase();
    if (needle !== query || move === 0) {
      query = needle;
      ranges = collect(needle);
      current = ranges.length === 0 ? -1 : firstOnScreen();
    } else if (ranges.length > 0) {
      current = (current + move + ranges.length) % ranges.length;
    }
    paint();
    reveal();
    report();
  };

  let zoomed = false;
  let place: RestorePoint | null = null;
  let hidden = false;
  let returning = false;

  const followed = (data: { type: unknown }): boolean => {
    if (data.type === "zoomed" && "zoomed" in data) {
      zoomed = data.zoomed === true;
      return true;
    }
    if (data.type === "shown" && "shown" in data) {
      returning = data.shown === true;
      if (returning) requestAnimationFrame(comeBack);
      else hidden = true;
      return true;
    }
    return false;
  };

  addEventListener("message", (event: MessageEvent) => {
    const data: unknown = event.data;
    if (
      event.source !== target ||
      typeof data !== "object" ||
      data === null ||
      !("type" in data)
    ) {
      return;
    }
    if (followed(data)) return;
    if (data.type === "scroll" && "x" in data && "y" in data) {
      const { x, y } = data;
      if (typeof x !== "number" || typeof y !== "number") return;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const area = document.scrollingElement ?? document.documentElement;
      area.scrollBy({ left: x, top: y, behavior: "instant" });
      return;
    }
    if (
      data.type !== "find" ||
      !("query" in data) ||
      typeof data.query !== "string" ||
      !("move" in data) ||
      typeof data.move !== "number"
    ) {
      return;
    }
    search(data.query, data.move);
  });

  addEventListener("keydown", (event) => {
    if (event.key === "Escape") tell({ type: "key", key: "Escape" });
  });

  const LINE = 16;

  const pansPage = (event: WheelEvent) => {
    if (!zoomed) return false;
    const root = document.scrollingElement ?? document.documentElement;
    for (
      let element = event.target instanceof Element ? event.target : null;
      element !== null && element !== root && element !== document.body;
      element = element.parentElement
    ) {
      const { overflowX, overflowY } = getComputedStyle(element);
      const down =
        /auto|scroll/.test(overflowY) &&
        (event.deltaY > 0
          ? element.scrollTop + element.clientHeight < element.scrollHeight - 1
          : event.deltaY < 0 && element.scrollTop > 0);
      const across =
        /auto|scroll/.test(overflowX) &&
        (event.deltaX > 0
          ? element.scrollLeft + element.clientWidth < element.scrollWidth - 1
          : event.deltaX < 0 && element.scrollLeft > 0);
      if (down || across) return false;
    }
    return true;
  };

  addEventListener(
    "wheel",
    (event) => {
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE : 1;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        tell({
          type: "pinch",
          x: event.clientX,
          y: event.clientY,
          deltaY: event.deltaY * unit,
          pinch: event.ctrlKey,
        });
        return;
      }
      if (!pansPage(event)) return;
      event.preventDefault();
      tell({ type: "pan", x: event.deltaX * unit, y: event.deltaY * unit });
    },
    { passive: false },
  );

  addEventListener(
    "click",
    (event) => {
      const link =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (link !== null && !link.getAttribute("href")?.startsWith("#")) {
        event.preventDefault();
      }
    },
    true,
  );

  let pending = restore;
  let queued = false;
  let watching: ResizeObserver | null = null;
  let giveUp = 0;
  const INPUTS = ["wheel", "keydown", "pointerdown", "touchstart"];

  const stop = () => {
    if (pending === null) return;
    pending = null;
    watching?.disconnect();
    window.clearTimeout(giveUp);
    for (const input of INPUTS) removeEventListener(input, stop, true);
  };

  const settle = (last: boolean) => {
    if (pending === null) return;
    const area = document.scrollingElement ?? document.documentElement;
    const reached =
      area.scrollHeight - area.clientHeight >= pending.y &&
      area.scrollWidth - area.clientWidth >= pending.x;
    if (!reached && !last) return;
    area.scrollTo({ left: pending.x, top: pending.y, behavior: "instant" });
    stop();
  };

  const restoreWhenLaidOut = () => {
    if (pending === null) return;
    for (const input of INPUTS) {
      addEventListener(input, stop, { capture: true, passive: true });
    }
    settle(false);
    if (pending === null) return;
    watching = new ResizeObserver(() => {
      settle(false);
    });
    watching.observe(document.documentElement);
    if (document.body !== null) watching.observe(document.body);
    giveUp = window.setTimeout(() => {
      settle(true);
    }, 3000);
  };

  const comeBack = () => {
    if (!returning) return;
    returning = false;
    hidden = false;
    if (place === null || pending !== null) return;
    const area = document.scrollingElement ?? document.documentElement;
    if (area.scrollLeft === place.x && area.scrollTop === place.y) return;
    pending = place;
    restoreWhenLaidOut();
  };

  addEventListener(
    "scroll",
    () => {
      const laidOut = document.documentElement.getClientRects().length > 0;
      if (hidden || pending !== null || !laidOut) return;
      const area = document.scrollingElement ?? document.documentElement;
      place = { x: area.scrollLeft, y: area.scrollTop };
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (place !== null) tell({ type: "scrolled", ...place });
      });
    },
    { passive: true },
  );

  const loaded = () => {
    tell({ type: "loaded" });
    restoreWhenLaidOut();
  };
  if (document.readyState === "complete") loaded();
  else addEventListener("load", loaded);
}
