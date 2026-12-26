import { useParams } from "@tanstack/react-router";

import { useWritePanel } from "~/features/reader/hooks/use-write-panel";
import type { ReaderView } from "~/features/reader/lib/reader-document";
import {
  withAnchor,
  withLines,
  withOtherView,
  withoutTab,
  withoutTabs,
  withTabBeside,
  withTabMoved,
  withTabNumbered,
  withTabSwapped,
  withVersionGone,
  withView,
} from "~/features/reader/lib/tab-moves";
import { rememberClosedTab } from "~/features/reader/stores/closed-tabs";
import { withFullPage } from "~/lib/panel-search";
import { memoryOf, withTab } from "~/lib/task-panels";

export type PanelActions = {
  showBeside: (step: 1 | -1) => void;
  showNumbered: (index: number) => void;
  close: (path: string) => void;
  leaveOut: (path: string) => void;
  leaveOutAll: (paths: readonly string[]) => void;
  leaveVersion: (version: {
    files: readonly string[];
    next: string | null;
  }) => void;
  move: (path: string, index: number) => void;
  toggleFullPage: () => void;
  showFullPage: (path: string) => void;
  setView: (view: ReaderView) => void;
  switchView: () => void;
  clearLines: () => void;
  followAnchor: (anchor: string | null) => void;
  swap: (from: string, to: string) => void;
};

function anyTab(): boolean {
  return true;
}

export function usePanelActions(
  listed: (path: string) => boolean = anyTab,
): PanelActions {
  const write = useWritePanel();
  const taskId = useParams({
    strict: false,
    select: (params) => params.taskId ?? null,
  });
  const leaveOut = (path: string): void => {
    write((search) => withoutTab(search, path));
  };
  return {
    showBeside: (step) => {
      write((search) => withTabBeside(search, { step, listed }));
    },
    showNumbered: (index) => {
      write((search) => withTabNumbered(search, { index, listed }));
    },
    close: (path) => {
      const tabs = taskId === null ? [] : (memoryOf(taskId)?.tabs ?? []);
      const index = tabs.findIndex((tab) => tab.path === path);
      const tab = tabs[index];
      if (taskId !== null && tab !== undefined) {
        rememberClosedTab(taskId, { tab, index });
      }
      leaveOut(path);
    },
    leaveOut,
    leaveOutAll: (paths) => {
      write((search) => withoutTabs(search, paths));
    },
    leaveVersion: (version) => {
      write((search) => withVersionGone(search, version));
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
    switchView: () => {
      write(withOtherView);
    },
    clearLines: () => {
      write((search) => withLines(search, null));
    },
    followAnchor: (anchor) => {
      write((search) => withAnchor(search, anchor));
    },
    swap: (from, to) => {
      write((search) => withTabSwapped(search, { from, to }));
    },
  };
}
