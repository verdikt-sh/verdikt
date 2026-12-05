import type { ReaderView } from "~/features/reader/lib/reader-document";
import { cleared, PANEL_KEYS, type PanelSearch } from "~/lib/panel-search";
import { withTab } from "~/lib/task-panels";

const CLOSED_PANEL_KEYS = PANEL_KEYS.filter((key) => key !== "dw");

export function withoutTab(search: PanelSearch, path: string): PanelSearch {
  const tabs = search.tabs ?? [];
  const index = tabs.indexOf(path);
  if (index === -1) return search;
  const left = tabs.filter((tab) => tab !== path);
  const shown = left[index] ?? left.at(-1);
  if (shown === undefined) return { ...search, ...cleared(CLOSED_PANEL_KEYS) };
  if (search.doc !== path) return { ...search, tabs: left };
  return withTab({ ...search, tabs: left }, { path: shown });
}

export function withTabMoved(
  search: PanelSearch,
  move: { path: string; index: number },
): PanelSearch {
  const tabs = search.tabs ?? [];
  const from = tabs.indexOf(move.path);
  if (from === -1) return search;
  const left = tabs.filter((tab) => tab !== move.path);
  const to = Math.max(0, from < move.index ? move.index - 1 : move.index);
  const moved = [...left.slice(0, to), move.path, ...left.slice(to)];
  const reordered = { ...search, tabs: moved };
  if (search.doc === move.path) return reordered;
  return withTab(reordered, { path: move.path });
}

export function withFullPage(search: PanelSearch, full: boolean): PanelSearch {
  return {
    ...search,
    full: full && search.doc !== undefined ? true : undefined,
  };
}

export function withView(search: PanelSearch, view: ReaderView): PanelSearch {
  return { ...search, dv: view === "source" ? "source" : undefined };
}

export function withLines(
  search: PanelSearch,
  lines: string | null,
): PanelSearch {
  return { ...search, lines: lines ?? undefined };
}

export function withAnchor(
  search: PanelSearch,
  anchor: string | null,
): PanelSearch {
  return { ...search, at: anchor ?? undefined };
}
