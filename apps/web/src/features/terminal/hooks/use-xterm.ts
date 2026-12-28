import type { TerminalHandle } from "@repo/sdk/terminal-channel";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useKeymap } from "~/components/app-shell/keymap-provider";
import { usePageVisibility } from "~/features/terminal/hooks/use-page-visibility";
import { Acknowledger } from "~/features/terminal/lib/acknowledger";
import { keepsFocusOutside } from "~/features/terminal/lib/focus-within";
import type { PastePart } from "~/features/terminal/lib/paste-safety";
import type { TerminalSurface } from "~/features/terminal/lib/terminal-surface";
import { createXterm } from "~/features/terminal/lib/xterm-factory";
import type {
  FindMove,
  FindResults,
  Xterm,
  XtermCallbacks,
} from "~/features/terminal/lib/xterm-factory";
import { takeXterm } from "~/features/terminal/lib/xterm-keep";
import type { HeldXterm } from "~/features/terminal/lib/xterm-keep";
import type { HoveredLink } from "~/features/terminal/lib/xterm-links";
import { xtermTheme } from "~/features/terminal/lib/xterm-theme";
import type { OpenPath } from "~/hooks/use-open-path";
import { hostPlatform } from "~/lib/host";
import { showTerminalOf, userLeftTerminalOf } from "~/lib/terminal-focus";

type PendingPaste = { shown: readonly PastePart[]; paste(): void };

type XtermView = {
  findResults: FindResults;
  find: (query: string, move: FindMove) => void;
  stopFind: () => void;
  resizeRefused: boolean;
  hoveredLink: HoveredLink | undefined;
  pendingPaste: PendingPaste | undefined;
  settlePaste: (confirmed: boolean) => void;
  focusTerminal: () => void;
};

const NO_RESULTS: FindResults = { current: 0, total: 0 };

type XtermPlace = {
  container: HTMLElement | null;
  keep: string | null;
  surface: TerminalSurface;
};

type XtermInput = {
  paths: OpenPath;
  shiftEnter?: string | null;
  onDrawn?: (() => void) | undefined;
};

function heldXterm(
  {
    container,
    keep,
    surface,
    terminalId,
  }: XtermPlace & { container: HTMLElement; terminalId: string },
  callbacks: XtermCallbacks,
): HeldXterm {
  const theme = () => xtermTheme(undefined, { surface });
  if (keep === null) {
    const xterm = createXterm(container, {
      ...callbacks,
      theme,
      platform: hostPlatform,
    });
    return {
      xterm,
      leave: () => {
        xterm.dispose();
      },
    };
  }
  return takeXterm(
    { place: keep, into: container, terminalId, callbacks },
    (element, relayed) =>
      createXterm(element, { ...relayed, theme, platform: hostPlatform }),
  );
}

export function useXterm(
  handle: TerminalHandle | undefined,
  {
    container,
    keep,
    surface,
    paths,
    shiftEnter = null,
    onDrawn,
  }: XtermPlace & XtermInput,
): XtermView {
  const [resizeRefused, setResizeRefused] = useState(false);
  const [hoveredLink, setHoveredLink] = useState<HoveredLink | undefined>();
  const [pendingPaste, setPendingPaste] = useState<PendingPaste | undefined>();
  const [findResults, setFindResults] = useState<FindResults>(NO_RESULTS);
  const terminal = useRef<Xterm | undefined>(undefined);
  const latestPaths = useRef(paths);
  const keymap = useKeymap();
  const latestKeymap = useRef(keymap);
  const latestShiftEnter = useRef(shiftEnter);
  const visible = usePageVisibility();
  useLayoutEffect(() => {
    latestPaths.current = paths;
    latestKeymap.current = keymap;
    latestShiftEnter.current = shiftEnter;
  });
  const drawn = useEffectEvent(() => {
    onDrawn?.();
  });
  useLayoutEffect(() => {
    if (handle === undefined || container === null) {
      return undefined;
    }
    const { xterm, leave } = heldXterm(
      { container, keep, surface, terminalId: handle.terminalId },
      {
        resize: async (grid) => handle.resize(grid),
        onResizeResult(accepted) {
          setResizeRefused(!accepted);
        },
        input(data) {
          handle.input(data);
        },
        onLinkHover: setHoveredLink,
        onFindResults: setFindResults,
        onPasteUnsafe(shown, paste) {
          setPendingPaste({ shown, paste });
        },
        pathLinks: () => latestPaths.current,
        shiftEnter: () => latestShiftEnter.current,
        keymap: () => latestKeymap.current,
      },
    );
    const acknowledger = new Acknowledger(handle);
    const stopSnapshots = handle.onSnapshot((snapshot) => {
      acknowledger.restart();
      xterm.writeSnapshot(snapshot);
    });
    const stopOutput = handle.onOutput((text) => {
      acknowledger.write(xterm, text);
    });
    const stopDrawn = xterm.whenDrawn(() => {
      drawn();
    });
    terminal.current = xterm;
    const left = keep !== null && userLeftTerminalOf(keep);
    if (!left && !keepsFocusOutside(container)) {
      xterm.focus();
    }
    const stopFocusRequests =
      keep === null
        ? () => undefined
        : showTerminalOf(keep, () => {
            xterm.focus();
          });
    return () => {
      stopFocusRequests();
      terminal.current = undefined;
      xterm.stopFind();
      handle.setVisible(false);
      stopSnapshots();
      stopOutput();
      stopDrawn();
      leave();
      setResizeRefused(false);
      setHoveredLink(undefined);
      setPendingPaste(undefined);
      setFindResults(NO_RESULTS);
    };
  }, [handle, container, keep, surface]);
  useEffect(() => {
    if (handle !== undefined && container !== null) {
      handle.setVisible(visible);
    }
  }, [handle, container, visible]);
  return {
    findResults,
    find: (query, move) => {
      terminal.current?.find(query, move);
    },
    stopFind: () => {
      terminal.current?.stopFind();
    },
    resizeRefused,
    hoveredLink,
    pendingPaste,
    settlePaste: (confirmed) => {
      if (confirmed) {
        pendingPaste?.paste();
      }
      setPendingPaste(undefined);
    },
    focusTerminal: () => {
      terminal.current?.focus();
    },
  };
}
