import { retainSearchParams } from "@tanstack/react-router";

export type PanelSearch = {
  tabs?: string[] | undefined;
  doc?: string | undefined;
  full?: true | undefined;
  dw?: number | undefined;
  at?: string | undefined;
  dv?: "source" | undefined;
  lines?: string | undefined;
  cc?: 1 | undefined;
};

export type PanelKey = keyof PanelSearch;

export type PanelBounds = { defaultWidth: number; min: number; max: number };

export type PanelTab = { path: string; lines?: string };

export const PLACE_KEYS = [
  "at",
  "dv",
  "lines",
] as const satisfies readonly PanelKey[];

export const RETAINED_KEYS = [
  "tabs",
  "doc",
  "dw",
  ...PLACE_KEYS,
] as const satisfies readonly PanelKey[];

export const PANEL_KEYS = [
  ...RETAINED_KEYS,
  "full",
] as const satisfies readonly PanelKey[];

const PREFERENCE_KEYS = ["cc"] as const satisfies readonly PanelKey[];

export type TabPlace = Pick<PanelSearch, (typeof PLACE_KEYS)[number]>;

export const READING_BOUNDS: PanelBounds = {
  defaultWidth: 620,
  min: 380,
  max: 900,
};

const PATH_LIMIT = 1024;

const LINES = /^[1-9]\d*(?:-[1-9]\d*)?$/;

const places = new Map<string, TabPlace>();

let placesOwner: string | null = null;

export const panelSearchMiddlewares = [
  retainSearchParams<PanelSearch>([...RETAINED_KEYS, ...PREFERENCE_KEYS]),
];

export function boundWidth(bounds: PanelBounds, width: number): number {
  return Math.round(Math.min(bounds.max, Math.max(bounds.min, width)));
}

export function cleared(keys: readonly PanelKey[]): PanelSearch {
  const search: PanelSearch = {};
  for (const key of keys) search[key] = undefined;
  return search;
}

function copied<Key extends PanelKey>(
  into: Pick<PanelSearch, Key>,
  from: { search: Pick<PanelSearch, Key>; key: Key },
): void {
  if (from.search[from.key] !== undefined)
    into[from.key] = from.search[from.key];
}

export function picked(
  search: PanelSearch,
  keys: readonly PanelKey[],
): PanelSearch {
  const panel: PanelSearch = {};
  for (const key of keys) copied(panel, { search, key });
  return panel;
}

function textOf(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" && value !== "" ? value : undefined;
}

function isPath(value: unknown): value is string {
  return (
    typeof value === "string" && value !== "" && value.length <= PATH_LIMIT
  );
}

function tabsOf(value: unknown): string[] {
  const listed: unknown[] = Array.isArray(value) ? value : [value];
  return [...new Set(listed.filter(isPath))];
}

function widthOf(value: unknown): number | undefined {
  const width = typeof value === "string" ? Number(value) : value;
  if (typeof width !== "number" || !Number.isFinite(width)) return undefined;
  return boundWidth(READING_BOUNDS, width);
}

function linesOf(value: unknown): string | undefined {
  const text = textOf(value);
  return text !== undefined && LINES.test(text) ? text : undefined;
}

function columnOf(value: unknown): 1 | undefined {
  return value === 1 || value === "1" ? 1 : undefined;
}

export function validatePanelSearch(
  search: Record<string, unknown>,
): PanelSearch {
  const listed = tabsOf(search.tabs);
  const asked = isPath(search.doc) ? search.doc : undefined;
  const tabs =
    asked === undefined || listed.includes(asked) ? listed : [...listed, asked];
  const doc = asked ?? tabs[0];
  const panel: PanelSearch = {};
  if (tabs.length > 0) panel.tabs = tabs;
  if (doc !== undefined) panel.doc = doc;
  if (doc !== undefined && (search.full === true || search.full === "true"))
    panel.full = true;
  const width = widthOf(search.dw);
  if (width !== undefined) panel.dw = width;
  const at = textOf(search.at);
  if (at !== undefined) panel.at = at;
  if (search.dv === "source") panel.dv = "source";
  const lines = linesOf(search.lines);
  if (lines !== undefined) panel.lines = lines;
  const column = columnOf(search.cc);
  if (column !== undefined) panel.cc = column;
  return panel;
}

export function isFullPage(panel: {
  taskId: string | null;
  search: PanelSearch;
}): boolean {
  return (
    panel.taskId !== null &&
    panel.search.full === true &&
    panel.search.doc !== undefined
  );
}

export function hasPanelKeys(search: PanelSearch): boolean {
  return RETAINED_KEYS.some((key) => search[key] !== undefined);
}

export function keepTabPlacesOf(taskId: string): void {
  if (placesOwner === taskId) return;
  places.clear();
  placesOwner = taskId;
}

export function rememberTab(
  tab: { taskId: string; path: string },
  place: TabPlace,
): void {
  keepTabPlacesOf(tab.taskId);
  places.set(tab.path, picked(place, PLACE_KEYS));
}

export function recalledTab(path: string): TabPlace {
  return places.get(path) ?? {};
}

export function withTab<Search extends PanelSearch>(
  search: Search,
  tab: PanelTab,
): Search & PanelSearch {
  const tabs = search.tabs ?? [];
  const place: TabPlace =
    tab.lines === undefined
      ? recalledTab(tab.path)
      : { ...recalledTab(tab.path), at: undefined, lines: tab.lines };
  return {
    ...search,
    tabs: tabs.includes(tab.path) ? tabs : [...tabs, tab.path],
    doc: tab.path,
    ...cleared(PLACE_KEYS),
    ...place,
  };
}
