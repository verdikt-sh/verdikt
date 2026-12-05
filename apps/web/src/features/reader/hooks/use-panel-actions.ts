import { useNavigate } from "@tanstack/react-router";

import type { ReaderView } from "~/features/reader/lib/reader-document";
import {
  withAnchor,
  withFullPage,
  withLines,
  withoutTab,
  withTabMoved,
  withView,
} from "~/features/reader/lib/tab-moves";
import type { PanelSearch } from "~/lib/panel-search";
import { withTab } from "~/lib/task-panels";

export type PanelActions = {
  close: (path: string) => void;
  move: (path: string, index: number) => void;
  toggleFullPage: () => void;
  showFullPage: (path: string) => void;
  setView: (view: ReaderView) => void;
  clearLines: () => void;
  followAnchor: (anchor: string | null) => void;
};

export function usePanelActions(): PanelActions {
  const navigate = useNavigate();
  const write = (move: (search: PanelSearch) => PanelSearch): void => {
    void navigate({
      to: ".",
      search: (previous) => ({ ...previous, ...move(previous) }),
      replace: true,
      resetScroll: false,
    });
  };
  return {
    close: (path) => {
      write((search) => withoutTab(search, path));
    },
    move: (path, index) => {
      write((search) => withTabMoved(search, { path, index }));
    },
    toggleFullPage: () => {
      write((search) => withFullPage(search, search.full !== true));
    },
    showFullPage: (path) => {
      write((search) =>
        withFullPage(
          search.doc === path ? search : withTab(search, { path }),
          true,
        ),
      );
    },
    setView: (view) => {
      write((search) => withView(search, view));
    },
    clearLines: () => {
      write((search) => withLines(search, null));
    },
    followAnchor: (anchor) => {
      write((search) => withAnchor(search, anchor));
    },
  };
}
