import type { TerminalSize } from "@repo/sdk";
import { type Keymap, keymapOf } from "@repo/sdk/electron-bridge";
import { type ISearchOptions, SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import type { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import type { ITheme } from "@xterm/xterm";

import {
  isBlank,
  keepAlternateLeft,
} from "~/features/terminal/lib/alternate-left";
import { cellSizeOf } from "~/features/terminal/lib/cell-size";
import {
  createClipboardWriter,
  decideOsc52,
} from "~/features/terminal/lib/osc52";
import {
  type PastePart,
  preparePaste,
} from "~/features/terminal/lib/paste-safety";
import { watchPixelRatio } from "~/features/terminal/lib/pixel-ratio";
import { StableCellFit } from "~/features/terminal/lib/stable-cell-fit";
import { keyHandler } from "~/features/terminal/lib/xterm-keys";
import {
  attachLinks,
  type LinkCallbacks,
} from "~/features/terminal/lib/xterm-links";
import { findColours, xtermTheme } from "~/features/terminal/lib/xterm-theme";
import {
  type DrawingBuffers,
  loadWebgl,
} from "~/features/terminal/lib/xterm-webgl";
import { attachSgrWheel } from "~/features/terminal/lib/xterm-wheel";

export type XtermCallbacks = {
  resize(grid: TerminalSize): Promise<void>;
  onResizeResult(accepted: boolean): void;
  input(data: string): void;
  onPasteUnsafe(shown: readonly PastePart[], paste: () => void): void;
  onFindResults?(results: FindResults): void;
  shiftEnter?(): string | null;
  keymap?(): Keymap | null;
} & LinkCallbacks;

export type FindResults = { current: number; total: number };

export type FindMove = 0 | 1 | -1;

export type XtermOptions = {
  theme?: () => ITheme;
  platform: string | null;
};

export type Xterm = {
  write(text: string, parsed?: () => void): void;
  writeSnapshot(snapshot: string): void;
  focus(): void;
  find(query: string, move: FindMove): void;
  stopFind(): void;
  forgetProgram(): void;
  grid(): TerminalSize;
  park(): void;
  unpark(): void;
  releaseWebgl(): void;
  shelve(): void;
  unshelve(): void;
  hideCursor(hidden: boolean): void;
  showWrittenOnly(only: boolean): void;
  whenDrawn(listener: () => void): () => void;
  dispose(): void;
};

const SCROLLBACK_LINES = 5000;
const MINIMUM_CONTRAST_RATIO = 4.5;
const FALLBACK_FONT_FAMILY = "monospace";
const FALLBACK_FONT_SIZE = 13;
const FULL_RESET = "\u001Bc";
const NO_FOCUS_REPORTS = "\u001B[?1004l";
const FOCUS_REPORTS = new Set(["\u001B[I", "\u001B[O"]);
const OSC_CLIPBOARD = 52;
const CTRL_V = "\u0016";
const WEBGL_RELEASE_MS = 1000;
const FIND_HIGHLIGHT_LIMIT = 1000;

function fontOf(container: HTMLElement): {
  fontFamily: string;
  fontSize: number;
} {
  const style = getComputedStyle(container);
  return {
    fontFamily: style.fontFamily || FALLBACK_FONT_FAMILY,
    fontSize: Number.parseFloat(style.fontSize) || FALLBACK_FONT_SIZE,
  };
}

function holdsImage(data: DataTransfer | null): boolean {
  return Array.from(data?.items ?? []).some((item) =>
    item.type.startsWith("image/"),
  );
}

function writtenRows(term: Terminal): number {
  const buffer = term.buffer.active;
  const cursorRow = buffer.viewportY === buffer.baseY ? buffer.cursorY : 0;
  for (let row = term.rows - 1; row > cursorRow; row -= 1) {
    if (buffer.getLine(buffer.viewportY + row)?.translateToString(true)) {
      return row + 1;
    }
  }
  return cursorRow + 1;
}

function fitWhenNeeded(term: Terminal, fit: StableCellFit): boolean {
  fit.holdCellSize();
  const proposed = fit.proposeDimensions();
  if (
    proposed !== undefined &&
    (proposed.cols !== term.cols || proposed.rows !== term.rows)
  ) {
    fit.fit();
    return true;
  }
  return false;
}

function guardOutput(
  term: Terminal,
  callbacks: XtermCallbacks,
): Pick<Xterm, "write" | "writeSnapshot" | "forgetProgram" | "dispose"> & {
  copy: (text: string) => void;
} {
  let pendingSnapshots = 0;
  let pasting = false;
  let programsForgotten = 0;
  const container = term.element?.parentElement ?? undefined;
  const onPaste = (event: ClipboardEvent): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const { text, safe, shown } = preparePaste(
      event.clipboardData?.getData("text/plain") ?? "",
      { bracketed: term.modes.bracketedPasteMode },
    );
    if (text === "") {
      if (holdsImage(event.clipboardData)) {
        callbacks.input(CTRL_V);
      }
      return;
    }
    const paste = (): void => {
      pasting = true;
      try {
        term.paste(text);
      } finally {
        pasting = false;
      }
    };
    if (safe) {
      paste();
    } else {
      callbacks.onPasteUnsafe(shown, paste);
    }
  };
  container?.addEventListener("paste", onPaste, { capture: true });
  const copy = createClipboardWriter((text) =>
    navigator.clipboard.writeText(text),
  );
  const clipboard = term.parser.registerOscHandler(OSC_CLIPBOARD, (data) => {
    const decision = decideOsc52(data, { replaying: pendingSnapshots > 0 });
    if (decision.kind === "write") {
      copy(decision.text);
    }
    return true;
  });
  const typing = term.onData((data) => {
    if (programsForgotten > 0 && FOCUS_REPORTS.has(data)) {
      return;
    }
    if (pendingSnapshots === 0 || pasting) {
      callbacks.input(data);
    }
  });
  let lastSnapshot: string | null = null;
  return {
    write: (text, parsed) => {
      if (text !== "") {
        lastSnapshot = null;
      }
      term.write(text, parsed);
    },
    writeSnapshot: (snapshot) => {
      if (snapshot === lastSnapshot) {
        return;
      }
      lastSnapshot = snapshot;
      pendingSnapshots += 1;
      term.write(`${FULL_RESET}${snapshot}`, () => {
        pendingSnapshots -= 1;
      });
    },
    forgetProgram: () => {
      programsForgotten += 1;
      term.write(NO_FOCUS_REPORTS, () => {
        programsForgotten -= 1;
      });
    },
    copy,
    dispose() {
      container?.removeEventListener("paste", onPaste, { capture: true });
      clipboard.dispose();
      typing.dispose();
    },
  };
}

export function createXterm(
  container: HTMLElement,
  { theme = xtermTheme, platform, ...callbacks }: XtermCallbacks & XtermOptions,
): Xterm {
  const root = document.documentElement;
  const term = new Terminal({
    ...fontOf(container),
    allowProposedApi: true,
    scrollback: SCROLLBACK_LINES,
    minimumContrastRatio: MINIMUM_CONTRAST_RATIO,
    screenReaderMode: true,
    theme: theme(),
  });
  term.open(container);
  const output = guardOutput(term, callbacks);
  term.attachCustomKeyEventHandler(
    keyHandler({
      keymap: () => callbacks.keymap?.() ?? keymapOf(platform ?? "", {}),
      copy: () => {
        if (term.hasSelection()) {
          output.copy(term.getSelection());
        }
      },
      shiftEnter: () => callbacks.shiftEnter?.() ?? null,
      send: (data) => {
        term.input(data);
      },
    }),
  );
  const links = attachLinks(term, { callbacks, platform });
  const wheel = attachSgrWheel(term);
  const alternate = keepAlternateLeft(term);
  const search = new SearchAddon({ highlightLimit: FIND_HIGHLIGHT_LIMIT });
  term.loadAddon(search);
  const findResults = search.onDidChangeResults(
    ({ resultIndex, resultCount }) => {
      callbacks.onFindResults?.({
        current: resultIndex + 1,
        total: resultCount,
      });
    },
  );
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = "11";
  const fit = new StableCellFit();
  term.loadAddon(fit);
  let disposed = false;
  let lastRequest = 0;
  let refused = false;
  const sendGrid = (grid: TerminalSize): void => {
    lastRequest += 1;
    const request = lastRequest;
    refused = false;
    const settle = (accepted: boolean): void => {
      if (disposed || request !== lastRequest) {
        return;
      }
      refused = !accepted;
      callbacks.onResizeResult(accepted);
    };
    callbacks.resize(grid).then(
      () => {
        settle(true);
      },
      () => {
        settle(false);
      },
    );
  };
  const resizing = term.onResize(({ cols, rows }) => {
    sendGrid({ cols, rows });
  });
  let parked = false;
  const fitOrResend = (): void => {
    if (parked) {
      return;
    }
    if (!fitWhenNeeded(term, fit) && refused) {
      sendGrid({ cols: term.cols, rows: term.rows });
    }
  };

  let webgl: WebglAddon | null = null;
  let buffers: DrawingBuffers | null = null;
  let webglLost = false;
  const startWebgl = (): void => {
    const loaded = loadWebgl(term, () => {
      webgl?.dispose();
      webgl = null;
      buffers = null;
      webglLost = true;
      fit.useRenderer("dom");
      fitOrResend();
    });
    webgl = loaded?.webgl ?? null;
    buffers = loaded?.buffers ?? null;
    fit.useRenderer(webgl === null ? "dom" : "webgl");
  };
  const stopWebgl = (): void => {
    webgl?.dispose();
    webgl = null;
    buffers = null;
    fit.useRenderer("dom");
  };
  startWebgl();
  webglLost = webgl === null;
  fitWhenNeeded(term, fit);

  let frame = 0;
  let waking = 0;
  let resting: ReturnType<typeof setTimeout> | undefined;
  let shelving: ReturnType<typeof setTimeout> | undefined;
  let painted = 0;
  let reading: ReturnType<typeof setTimeout> | undefined;
  const stopReading = (): void => {
    cancelAnimationFrame(painted);
    clearTimeout(reading);
  };
  const wake = (): void => {
    parked = false;
    painted = requestAnimationFrame(() => {
      reading = setTimeout(() => {
        term.options.screenReaderMode = true;
      });
    });
    if (webgl === null && !webglLost) {
      startWebgl();
    }
    fitOrResend();
  };
  let writtenOnly = false;
  const clipToWritten = (): void => {
    container.style.maxHeight = writtenOnly
      ? `${writtenRows(term) * cellSizeOf(term).height}px`
      : "";
    container.style.overflow = writtenOnly ? "hidden" : "";
  };
  const fitNextFrame = (): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fitOrResend);
  };
  const resizeObserver = new ResizeObserver(fitNextFrame);
  resizeObserver.observe(container);
  const stopWatchingRatio = watchPixelRatio(() => {
    cancelAnimationFrame(frame);
    fitOrResend();
  });

  let dark = root.classList.contains("dark");
  const themeObserver = new MutationObserver(() => {
    const nowDark = root.classList.contains("dark");
    if (nowDark !== dark) {
      dark = nowDark;
      term.options.theme = theme();
    }
  });
  themeObserver.observe(root, { attributes: true, attributeFilter: ["class"] });

  return {
    write: output.write,
    writeSnapshot: output.writeSnapshot,
    forgetProgram: output.forgetProgram,
    focus() {
      term.focus();
    },
    find(query, move) {
      if (query === "") {
        search.clearDecorations();
        term.clearSelection();
        callbacks.onFindResults?.({ current: 0, total: 0 });
        return;
      }
      const colours = findColours();
      const options: ISearchOptions = { incremental: move === 0 };
      if (colours !== undefined) {
        options.decorations = {
          matchBorder: colours.match,
          matchOverviewRuler: colours.match,
          activeMatchBackground: colours.current,
          activeMatchColorOverviewRuler: colours.current,
        };
      }
      const found =
        move === -1
          ? search.findPrevious(query, options)
          : search.findNext(query, options);
      if (!found || colours === undefined) {
        callbacks.onFindResults?.({
          current: found ? 1 : 0,
          total: found ? 1 : 0,
        });
      }
    },
    stopFind() {
      search.clearDecorations();
      term.clearSelection();
    },
    grid() {
      return { cols: term.cols, rows: term.rows };
    },
    park() {
      parked = true;
      stopReading();
      term.options.screenReaderMode = false;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(waking);
    },
    releaseWebgl() {
      if (parked && webgl !== null && resting === undefined) {
        resting = setTimeout(() => {
          resting = undefined;
          stopWebgl();
        }, WEBGL_RELEASE_MS);
      }
    },
    shelve() {
      if (buffers !== null && shelving === undefined) {
        shelving = setTimeout(() => {
          shelving = undefined;
          buffers?.shelve();
        }, WEBGL_RELEASE_MS);
      }
    },
    unshelve() {
      clearTimeout(shelving);
      shelving = undefined;
      if (buffers?.unshelve() === true) {
        term.refresh(0, term.rows - 1);
      }
    },
    hideCursor(hidden) {
      term.options.cursorInactiveStyle = hidden ? "none" : "outline";
    },
    showWrittenOnly(only) {
      writtenOnly = only;
      clipToWritten();
      if (only) {
        term.write("", () => {
          output.write(alternate.takeLeft() ?? "", clipToWritten);
        });
      }
    },
    whenDrawn(listener) {
      const rendering = term.onRender(() => {
        if (!isBlank(term.buffer.active, term.rows)) {
          rendering.dispose();
          listener();
        }
      });
      return () => {
        rendering.dispose();
      };
    },
    unpark() {
      if (parked) {
        clearTimeout(resting);
        resting = undefined;
        term.refresh(0, term.rows - 1);
        cancelAnimationFrame(waking);
        waking = requestAnimationFrame(wake);
      }
    },
    dispose() {
      disposed = true;
      output.dispose();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(waking);
      clearTimeout(resting);
      clearTimeout(shelving);
      stopReading();
      resizeObserver.disconnect();
      stopWatchingRatio();
      themeObserver.disconnect();
      resizing.dispose();
      links.dispose();
      wheel.dispose();
      alternate.dispose();
      findResults.dispose();
      search.dispose();
      webgl?.dispose();
      webgl = null;
      term.dispose();
    },
  };
}
