import { useState } from "react";

import { useTabOpened } from "~/components/app-shell/tab-link";
import type { PanelActions } from "~/features/reader/hooks/use-panel-actions";
import type { PanelState } from "~/features/reader/hooks/use-panel-state";
import { useClose } from "~/hooks/use-close";
import { useShortcut } from "~/hooks/use-shortcut";
import { terminalHasFocus } from "~/lib/terminal-focus";

const LAST_TAB = 8;

function useTabKeys(state: PanelState, actions: PanelActions): void {
  const { tabs, doc, full } = state;
  const tabOpened = useTabOpened();
  useShortcut("next-tab", () => {
    if (doc === null) return;
    actions.showBeside(1);
    tabOpened();
  });
  useShortcut("previous-tab", () => {
    if (doc === null) return;
    actions.showBeside(-1);
    tabOpened();
  });
  useShortcut("go-to-tab", (digit) => {
    const index = digit === LAST_TAB ? -1 : digit;
    if (tabs.at(index) === undefined) return;
    actions.showNumbered(index);
    tabOpened();
  });
  useShortcut("close-tab", (_index, chosen) => {
    if (doc !== null && (chosen || !terminalHasFocus())) actions.close(doc);
  });
  useShortcut("show-file-full-page", () => {
    if (doc !== null) actions.toggleFullPage();
  });
  useClose(
    (event) => {
      if (!full) return;
      event.preventDefault();
      actions.toggleFullPage();
    },
    { layer: true },
  );
}

function useFullPageEntry(state: PanelState): string | null {
  const { full, doc } = state;
  const [entry, setEntry] = useState({ full, path: full ? doc : null });
  if (entry.full !== full) {
    setEntry({ full, path: full ? doc : null });
  } else if (entry.path !== null && entry.path !== doc) {
    setEntry({ full, path: null });
  }
  return entry.path;
}

export function useTabPanel(
  state: PanelState,
  actions: PanelActions,
): string | null {
  useTabKeys(state, actions);
  return useFullPageEntry(state);
}
