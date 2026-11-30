import { useEffect, useState } from "react";

import type { PanelActions } from "~/features/reader/hooks/use-panel-actions";
import type { PanelState } from "~/features/reader/hooks/use-panel-state";
import { useClose } from "~/hooks/use-close";
import { useShortcut } from "~/hooks/use-shortcut";
import { rememberTab } from "~/lib/panel-search";
import { terminalHasFocus } from "~/lib/terminal-focus";

function useTabKeys(state: PanelState, actions: PanelActions): void {
  const { doc, full } = state;
  useShortcut("close-tab", () => {
    if (doc !== null && !terminalHasFocus()) actions.close(doc);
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
  const { taskId, doc, place } = state;
  useTabKeys(state, actions);
  const focusOnShow = useFullPageEntry(state);
  useEffect(() => {
    if (taskId !== null && doc !== null) {
      rememberTab({ taskId, path: doc }, place);
    }
  }, [taskId, doc, place]);
  return focusOnShow;
}
