import { create } from "zustand";

import {
  isGroupKey,
  readGroupsFolded,
  writeGroupsFolded,
} from "~/features/sidebar/lib/groups-folded";
import type { TreeMove } from "~/features/sidebar/lib/tree-moves";

type SidebarActions = {
  navigate: (move: TreeMove) => void;
  startRenaming: (key: string) => void;
  stopRenaming: (key: string) => void;
  openMenu: (point: RowMenuPoint) => void;
  closeMenu: () => void;
};

export type RowMenuPoint = { key: string; x: number; y: number };

type SidebarState = {
  expanded: ReadonlySet<string>;
  folded: ReadonlySet<string>;
  selected: string | null;
  renaming: string | null;
  menu: RowMenuPoint | null;
  actions: SidebarActions;
};

const useSidebarStore = create<SidebarState>()((set, get) => ({
  expanded: new Set(),
  folded: new Set(readGroupsFolded()),
  selected: null,
  renaming: null,
  menu: null,
  actions: {
    navigate: ({ selected, expand, collapse }) => {
      set((state) => {
        const expanded = new Set(state.expanded);
        const folded = new Set(state.folded);
        if (expand !== null) {
          expanded.add(expand);
          folded.delete(expand);
        }
        if (collapse !== null) {
          expanded.delete(collapse);
          folded.add(collapse);
        }
        return { selected, expanded, folded };
      });
      if (isGroupKey(expand) || isGroupKey(collapse)) {
        writeGroupsFolded(get().folded);
      }
    },
    startRenaming: (key) => {
      set({ renaming: key });
    },
    stopRenaming: (key) => {
      set((state) => (state.renaming === key ? { renaming: null } : state));
    },
    openMenu: (point) => {
      set({ menu: point });
    },
    closeMenu: () => {
      set({ menu: null });
    },
  },
}));

export function useExpandedRows(): ReadonlySet<string> {
  return useSidebarStore((state) => state.expanded);
}

export function useFoldedRows(): ReadonlySet<string> {
  return useSidebarStore((state) => state.folded);
}

export function expandedRowsNow(): ReadonlySet<string> {
  return useSidebarStore.getState().expanded;
}

export function foldedRowsNow(): ReadonlySet<string> {
  return useSidebarStore.getState().folded;
}

export function useSelectedRow(): string | null {
  return useSidebarStore((state) => state.selected);
}

export function useRenamingRow(): string | null {
  return useSidebarStore((state) => state.renaming);
}

export function useRowMenu(): RowMenuPoint | null {
  return useSidebarStore((state) => state.menu);
}

export function useSidebarActions(): SidebarActions {
  return useSidebarStore((state) => state.actions);
}
