import type { ZoomStep } from "~/features/reader/lib/html/page-zoom";

export type ToFrame = { type: "find"; query: string; move: 0 | 1 | -1 };

export type FromFrame =
  | { type: "loaded" }
  | { type: "scrolled"; x: number; y: number }
  | { type: "found"; total: number; current: number }
  | { type: "key"; key: "Escape" }
  | { type: "zoom"; to: ZoomStep }
  | { type: "zoom-wheel"; deltaY: number; pinch: boolean }
  | { type: "measured"; width: number; viewport: number };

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

  addEventListener("message", (event: MessageEvent) => {
    const data: unknown = event.data;
    if (
      event.source !== target ||
      typeof data !== "object" ||
      data === null ||
      !("type" in data) ||
      data.type !== "find"
    ) {
      return;
    }
    if (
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

  const ZOOM_KEYS: Record<string, ZoomStep> = {
    "=": "in",
    "+": "in",
    "-": "out",
    "0": "actual",
  };
  addEventListener("keydown", (event) => {
    if (!event.metaKey && !event.ctrlKey) return;
    const to = ZOOM_KEYS[event.key];
    if (to === undefined) return;
    event.preventDefault();
    tell({ type: "zoom", to });
  });

  addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      tell({ type: "zoom-wheel", deltaY: event.deltaY, pinch: event.ctrlKey });
    },
    { passive: false },
  );

  const TYPING =
    "input,textarea,select,button,summary,a[href],[contenteditable]:not([contenteditable='false'])";
  let held: { up: boolean; dragged: boolean } | null = null;
  let dragFrom: { x: number; y: number } | null = null;
  let swallowClick = false;

  addEventListener("keydown", (event) => {
    if (event.key !== " " || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    const focused = event.target instanceof Element ? event.target : null;
    if (focused !== null && focused.closest(TYPING) !== null) return;
    event.preventDefault();
    if (held !== null) return;
    held = { up: event.shiftKey, dragged: false };
    document.documentElement.style.cursor = "grab";
  });

  const letGo = () => {
    held = null;
    dragFrom = null;
    swallowClick = false;
    document.documentElement.style.cursor = "";
  };

  addEventListener("keyup", (event) => {
    if (event.key !== " " || held === null) return;
    if (!held.dragged) {
      const area = document.scrollingElement ?? document.documentElement;
      const page = area.clientHeight * 0.875;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      area.scrollBy({
        top: held.up ? -page : page,
        behavior: still ? "instant" : "smooth",
      });
    }
    letGo();
  });

  addEventListener("blur", letGo);

  addEventListener(
    "pointerdown",
    (event) => {
      if (held === null || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      dragFrom = { x: event.clientX, y: event.clientY };
      swallowClick = false;
      if (event.target instanceof Element) {
        event.target.setPointerCapture(event.pointerId);
      }
      document.documentElement.style.cursor = "grabbing";
    },
    true,
  );

  addEventListener(
    "pointermove",
    (event) => {
      if (held === null || dragFrom === null) return;
      event.preventDefault();
      const area = document.scrollingElement ?? document.documentElement;
      area.scrollBy({
        left: dragFrom.x - event.clientX,
        top: dragFrom.y - event.clientY,
        behavior: "instant",
      });
      dragFrom = { x: event.clientX, y: event.clientY };
      held.dragged = true;
      swallowClick = true;
    },
    true,
  );

  addEventListener(
    "pointerup",
    () => {
      if (held === null) return;
      dragFrom = null;
      document.documentElement.style.cursor = "grab";
    },
    true,
  );

  addEventListener(
    "click",
    (event) => {
      if (!swallowClick) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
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

  addEventListener(
    "scroll",
    () => {
      if (queued || pending !== null) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const area = document.scrollingElement ?? document.documentElement;
        tell({ type: "scrolled", x: area.scrollLeft, y: area.scrollTop });
      });
    },
    { passive: true },
  );

  let measuring = false;
  const measure = () => {
    const area = document.scrollingElement ?? document.documentElement;
    tell({
      type: "measured",
      width: area.scrollWidth,
      viewport: area.clientWidth,
    });
  };
  const remeasure = () => {
    if (measuring) return;
    measuring = true;
    requestAnimationFrame(() => {
      measuring = false;
      measure();
    });
  };
  addEventListener("resize", remeasure);

  const loaded = () => {
    tell({ type: "loaded" });
    measure();
    restoreWhenLaidOut();
    new ResizeObserver(remeasure).observe(
      document.body ?? document.documentElement,
    );
  };
  if (document.readyState === "complete") loaded();
  else addEventListener("load", loaded);
}
