import { useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type GroupImperativeHandle,
  type Layout,
  type LayoutChangedMeta,
  useGroupRef,
} from "react-resizable-panels";

import {
  type FullPageDrag,
  useFullPageDrag,
} from "~/features/shell/hooks/use-full-page-drag";
import {
  fitPanels,
  fitReading,
  foldedSides,
  PANEL_BOUNDS,
  type PanelLayout,
  type PanelSide,
  type PanelsLayout,
  type PanelWidths,
  readWidths,
  type RightPanelMode,
  sameWidths,
  SCRIPT_BOUNDS,
  toGroupLayout,
} from "~/features/shell/lib/panel-layout";
import {
  useKeptPanel,
  usePanel,
  usePanelsActions,
  useReadingWidth,
  useScriptWidth,
} from "~/features/shell/stores/panels";
import { type PanelBounds, READING_BOUNDS } from "~/lib/panel-search";

const RIGHT_BOUNDS = {
  none: PANEL_BOUNDS.right,
  list: PANEL_BOUNDS.right,
  reading: READING_BOUNDS,
  script: SCRIPT_BOUNDS,
} as const satisfies Record<RightPanelMode, PanelBounds>;

type RightPanel = {
  mode: RightPanelMode;
  width: number | null;
  fullPage: boolean;
};

type PanelLayoutBridge = {
  groupRef: React.RefObject<GroupImperativeHandle | null>;
  groupElementRef: React.RefObject<HTMLDivElement | null>;
  initialWidths: Record<PanelSide, number>;
  bounds: Record<PanelSide, PanelBounds>;
  folded: Record<PanelSide, boolean>;
  sidebarWidth: number;
  onLayoutChange: (layout: Layout) => void;
  onLayoutChanged: (layout: Layout, meta: LayoutChangedMeta) => void;
  fullPageDrag: FullPageDrag;
  grabbed: (side: PanelSide) => void;
  reset: (side: PanelSide) => void;
};

function useGroupWidth(
  element: React.RefObject<HTMLDivElement | null>,
): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const target = element.current;
    if (target === null) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setWidth(entry.contentRect.width);
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  }, [element]);
  return width;
}

function rightIntent(
  right: RightPanel,
  stored: { list: PanelLayout; reading: number; script: number },
): PanelLayout {
  switch (right.mode) {
    case "none": {
      return { ...stored.list, folded: true };
    }
    case "list": {
      return stored.list;
    }
    case "reading": {
      return {
        width: right.width ?? stored.reading,
        folded: stored.list.folded,
      };
    }
    case "script": {
      return { width: stored.script, folded: stored.list.folded };
    }
  }
}

export function usePanelLayout(right: RightPanel): PanelLayoutBridge {
  const sidebar = usePanel("sidebar");
  const list = usePanel("right");
  const readingWidth = useReadingWidth();
  const scriptWidth = useScriptWidth();
  const wanted = rightIntent(right, {
    list,
    reading: readingWidth,
    script: scriptWidth,
  });
  const reading = right.mode === "reading";
  const script = right.mode === "script";
  const besidePage = reading || script;
  const rightBounds = RIGHT_BOUNDS[right.mode];
  const kept = useKeptPanel();
  const actions = usePanelsActions();
  const navigate = useNavigate();
  const groupRef = useGroupRef();
  const groupElementRef = useRef<HTMLDivElement | null>(null);
  const grabbedSide = useRef<PanelSide | null>(null);
  const fittedWidths = useRef<PanelWidths | null>(null);
  const fullPageDrag = useFullPageDrag({
    reading,
    fullPage: right.fullPage,
    sidebar,
    groupElementRef,
  });
  const groupWidth = useGroupWidth(groupElementRef);
  const [initialWidths] = useState(() => ({
    sidebar: sidebar.folded ? 0 : sidebar.width,
    right: wanted.folded ? 0 : wanted.width,
  }));
  const [sidebarWidth, setSidebarWidth] = useState(initialWidths.sidebar);
  const [folded, setFolded] = useState(() => ({
    sidebar: sidebar.folded,
    right: wanted.folded,
  }));

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (group === null || groupWidth <= 0) return;
    const intent: PanelsLayout = {
      sidebar,
      right: { width: wanted.width, folded: wanted.folded },
    };
    const widths = besidePage
      ? fitReading(intent, { width: groupWidth, right: rightBounds })
      : fitPanels(intent, { width: groupWidth, kept, right: rightBounds });
    fittedWidths.current = widths;
    const apply = (): void => {
      if (sameWidths(readWidths(group.getLayout(), groupWidth), widths)) return;
      group.setLayout(toGroupLayout(widths, groupWidth));
    };
    apply();
    queueMicrotask(apply);
  }, [
    groupRef,
    sidebar,
    wanted.width,
    wanted.folded,
    kept,
    groupWidth,
    rightBounds,
    besidePage,
  ]);

  const writeReadingWidth = (width: number | undefined): void => {
    void navigate({
      to: ".",
      search: (previous) => ({ ...previous, dw: width }),
      replace: true,
      resetScroll: false,
    });
  };

  const measuredGroupWidth = (): number => {
    const shown = groupElementRef.current?.getBoundingClientRect().width ?? 0;
    return shown > 0 ? shown : groupWidth;
  };

  const putBack = (): void => {
    const widths = fittedWidths.current;
    if (widths === null) return;
    groupRef.current?.setLayout(toGroupLayout(widths, measuredGroupWidth()));
  };

  const onLayoutChange = (layout: Layout): void => {
    const shown = readWidths(layout, measuredGroupWidth());
    setSidebarWidth(Math.round(shown.sidebar));
  };

  const onLayoutChanged = (layout: Layout, meta: LayoutChangedMeta): void => {
    const width = measuredGroupWidth();
    const shown = readWidths(layout, width);
    setSidebarWidth(Math.round(shown.sidebar));
    const next = foldedSides(shown);
    setFolded((previous) =>
      previous.sidebar === next.sidebar && previous.right === next.right
        ? previous
        : next,
    );
    const side = grabbedSide.current;
    if (!meta.isUserInteraction || side === null) return;
    if (side === "right" && fullPageDrag.endsFullPage()) {
      queueMicrotask(putBack);
    } else if (next[side]) {
      actions.fold(side);
    } else if (side === "right" && reading) {
      const fitted = fitReading(
        { sidebar, right: { width: shown.right, folded: false } },
        { width, right: READING_BOUNDS },
      ).right;
      const resized = Math.round(fitted > 0 ? fitted : shown.right);
      actions.readingResized(resized);
      writeReadingWidth(resized);
    } else if (side === "right" && script) {
      actions.scriptResized(shown.right);
    } else {
      actions.resized(side, shown[side]);
    }
  };

  return {
    groupRef,
    groupElementRef,
    initialWidths,
    bounds: { sidebar: PANEL_BOUNDS.sidebar, right: rightBounds },
    folded,
    sidebarWidth,
    onLayoutChange,
    onLayoutChanged,
    fullPageDrag,
    grabbed: (side) => {
      grabbedSide.current = side;
    },
    reset: (side) => {
      if (side === "right" && reading) {
        actions.readingReset();
        writeReadingWidth(undefined);
      } else if (side === "right" && script) {
        actions.scriptReset();
      } else {
        actions.reset(side);
      }
    },
  };
}
