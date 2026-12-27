import { create } from "zustand";

import {
  PANEL_BOUNDS,
  type PanelLayout,
  type PanelSide,
  type ReadingLayout,
  SCRIPT_BOUNDS,
} from "~/features/shell/lib/panel-layout";
import {
  readPanels,
  type StoredPanels,
  writePanels,
} from "~/features/shell/lib/panels-storage";
import { boundWidth, READING_BOUNDS } from "~/lib/panel-search";

type PanelsActions = {
  fold(side: PanelSide): void;
  unfold(side: PanelSide): void;
  reset(side: PanelSide): void;
  resized(side: PanelSide, width: number): void;
  readingResized(width: number): void;
  readingReset(): void;
  scriptResized(width: number): void;
  scriptReset(): void;
};

type PanelsState = StoredPanels & {
  kept: PanelSide;
  scriptWidth: number;
  actions: PanelsActions;
};

const usePanelsStore = create<PanelsState>()((set, get) => {
  const stored = (): StoredPanels => {
    const state = get();
    return {
      sidebar: state.sidebar,
      right: state.right,
      reading: state.reading,
    };
  };

  const change = (
    side: PanelSide,
    next: { layout: Partial<PanelLayout>; kept: boolean },
  ): void => {
    const state = get();
    const layout: StoredPanels = {
      ...stored(),
      [side]: { ...state[side], ...next.layout },
    };
    set({ ...layout, kept: next.kept ? side : state.kept });
    writePanels(layout);
  };

  const read = (reading: ReadingLayout): void => {
    const layout: StoredPanels = {
      ...stored(),
      right: { ...get().right, folded: false },
      reading,
    };
    set({ ...layout, kept: "right" });
    writePanels(layout);
  };

  return {
    ...readPanels(),
    kept: "right",
    scriptWidth: SCRIPT_BOUNDS.defaultWidth,
    actions: {
      fold: (side) => {
        change(side, { layout: { folded: true }, kept: false });
      },
      unfold: (side) => {
        change(side, { layout: { folded: false }, kept: true });
      },
      reset: (side) => {
        change(side, {
          layout: { width: PANEL_BOUNDS[side].defaultWidth, folded: false },
          kept: true,
        });
      },
      resized: (side, width) => {
        change(side, {
          layout: {
            width: boundWidth(PANEL_BOUNDS[side], width),
            folded: false,
          },
          kept: true,
        });
      },
      readingResized: (width) => {
        read({ width: boundWidth(READING_BOUNDS, width) });
      },
      readingReset: () => {
        read({ width: READING_BOUNDS.defaultWidth });
      },
      scriptResized: (width) => {
        set({ scriptWidth: boundWidth(SCRIPT_BOUNDS, width) });
      },
      scriptReset: () => {
        set({ scriptWidth: SCRIPT_BOUNDS.defaultWidth });
      },
    },
  };
});

export function usePanel(side: PanelSide): PanelLayout {
  return usePanelsStore((state) => state[side]);
}

export function useReadingWidth(): number {
  return usePanelsStore((state) => state.reading.width);
}

export function useScriptWidth(): number {
  return usePanelsStore((state) => state.scriptWidth);
}

export function useKeptPanel(): PanelSide {
  return usePanelsStore((state) => state.kept);
}

export function usePanelsActions(): PanelsActions {
  return usePanelsStore((state) => state.actions);
}
