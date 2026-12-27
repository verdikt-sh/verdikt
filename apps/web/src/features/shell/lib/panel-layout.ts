import { type PanelBounds, READING_BOUNDS } from "~/lib/panel-search";

export type PanelSide = "sidebar" | "right";

export type PanelLayout = { width: number; folded: boolean };

export type PanelsLayout = Record<PanelSide, PanelLayout>;

export type PanelWidths = Record<PanelSide, number>;

export type GroupLayout = Record<string, number>;

export type RightPanelMode = "none" | "list" | "reading" | "script";

export type ReadingLayout = { width: number };

export const PANEL_SIDES: readonly PanelSide[] = ["sidebar", "right"];

export const PANEL_BOUNDS: Record<PanelSide, PanelBounds> = {
  sidebar: { defaultWidth: 260, min: 200, max: 420 },
  right: { defaultWidth: 300, min: 240, max: 520 },
};

export const SCRIPT_BOUNDS: PanelBounds = {
  defaultWidth: 440,
  min: PANEL_BOUNDS.right.min,
};

export const MAIN_MIN_WIDTH = 440;

export const COLLAPSE_BELOW_MIN = 70;

export const WINDOW_CONTROLS_WIDTH = 84;

export const PANEL_IDS = {
  sidebar: "sidebar",
  main: "main",
  right: "right-panel",
} as const;

export function defaultPanels(): PanelsLayout {
  return {
    sidebar: { width: PANEL_BOUNDS.sidebar.defaultWidth, folded: false },
    right: { width: PANEL_BOUNDS.right.defaultWidth, folded: false },
  };
}

export function rightPanelMode(screen: {
  taskId: string | null;
  tabs: number;
  list: boolean;
  script?: boolean;
}): RightPanelMode {
  if (screen.script === true) return "script";
  if (screen.tabs > 0 && screen.taskId !== null) return "reading";
  return screen.list ? "list" : "none";
}

function otherSide(side: PanelSide): PanelSide {
  return side === "sidebar" ? "right" : "sidebar";
}

function wantedWidth(layout: PanelLayout): number {
  return layout.folded ? 0 : layout.width;
}

export function fitPanels(
  intent: PanelsLayout,
  space: { width: number; kept: PanelSide; right: PanelBounds },
): PanelWidths {
  const room = Math.max(0, space.width - MAIN_MIN_WIDTH);
  const { kept } = space;
  const bounds: Record<PanelSide, PanelBounds> = {
    sidebar: PANEL_BOUNDS.sidebar,
    right: space.right,
  };
  const yielding = otherSide(kept);
  const keptWidth = wantedWidth(intent[kept]);
  const yieldingWidth = wantedWidth(intent[yielding]);
  const widths = (keep: number, yieldTo: number): PanelWidths =>
    kept === "sidebar"
      ? { sidebar: keep, right: yieldTo }
      : { sidebar: yieldTo, right: keep };

  if (keptWidth + yieldingWidth <= room) {
    return widths(keptWidth, yieldingWidth);
  }
  const squeezed = room - keptWidth;
  if (yieldingWidth > 0 && squeezed >= bounds[yielding].min) {
    return widths(keptWidth, squeezed);
  }
  const keptFit = Math.min(keptWidth, room);
  return widths(keptFit >= bounds[kept].min ? keptFit : 0, 0);
}

export function fitReading(
  intent: PanelsLayout,
  space: { width: number; right: PanelBounds },
): PanelWidths {
  const besideSidebar = fitPanels(intent, { ...space, kept: "sidebar" });
  if (besideSidebar.right > 0 || intent.right.folded) return besideSidebar;
  return fitPanels(intent, { ...space, kept: "right" });
}

export function readingRoom(sidebar: PanelLayout, width: number): PanelWidths {
  return fitReading(
    { sidebar, right: { width, folded: false } },
    { width, right: READING_BOUNDS },
  );
}

export function asksFullPage(reader: {
  dragged: number;
  room: number;
}): boolean {
  return reader.room > 0 && reader.dragged > reader.room + COLLAPSE_BELOW_MIN;
}

export function readWidths(
  layout: GroupLayout,
  groupWidth: number,
): PanelWidths {
  const pixels = (id: string): number => ((layout[id] ?? 0) / 100) * groupWidth;
  return {
    sidebar: pixels(PANEL_IDS.sidebar),
    right: pixels(PANEL_IDS.right),
  };
}

export function sameWidths(shown: PanelWidths, wanted: PanelWidths): boolean {
  return PANEL_SIDES.every((side) => Math.abs(shown[side] - wanted[side]) < 1);
}

export function isFolded(width: number): boolean {
  return width < 1;
}

export function foldedSides(widths: PanelWidths): Record<PanelSide, boolean> {
  return { sidebar: isFolded(widths.sidebar), right: isFolded(widths.right) };
}

export function headerInset(window: {
  platform: string | null;
  fullScreen: boolean;
}): number {
  return window.platform === "darwin" && !window.fullScreen
    ? WINDOW_CONTROLS_WIDTH
    : 0;
}

export function toGroupLayout(
  widths: PanelWidths,
  groupWidth: number,
): GroupLayout {
  const percent = (pixels: number): number => (pixels / groupWidth) * 100;
  return {
    [PANEL_IDS.sidebar]: percent(widths.sidebar),
    [PANEL_IDS.main]: percent(groupWidth - widths.sidebar - widths.right),
    [PANEL_IDS.right]: percent(widths.right),
  };
}
