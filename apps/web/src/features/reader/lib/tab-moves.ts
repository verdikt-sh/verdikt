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

export function withoutTabs(
  search: PanelSearch,
  paths: readonly string[],
): PanelSearch {
  return paths.reduce(withoutTab, search);
}

export function withTabAt(
  search: PanelSearch,
  { path, index }: { path: string; index: number },
): PanelSearch {
  const tabs = (search.tabs ?? []).filter((tab) => tab !== path);
  return withTab(
    { ...search, tabs: [...tabs.slice(0, index), path, ...tabs.slice(index)] },
    { path },
  );
}

function withTabShown(search: PanelSearch, path?: string): PanelSearch {
  return path === undefined || path === search.doc
    ? search
    : withTab(search, { path });
}

export function listedAmong(
  { tabs, doc }: { tabs: readonly string[]; doc: string | null },
  listed: (path: string) => boolean,
): { tabs: readonly string[]; doc: string | null } {
  const left = tabs.filter(listed);
  const shown = doc !== null && left.includes(doc) ? doc : null;
  return { tabs: left, doc: shown ?? left.at(-1) ?? null };
}

export function withTabBeside(
  search: PanelSearch,
  { step, listed }: { step: 1 | -1; listed: (path: string) => boolean },
): PanelSearch {
  if (search.doc === undefined) return search;
  const { tabs, doc } = listedAmong(
    { tabs: search.tabs ?? [], doc: search.doc },
    listed,
  );
  if (doc === null) return search;
  const from = tabs.indexOf(doc);
  return withTabShown(search, tabs.at((from + step) % tabs.length));
}

export function withTabNumbered(
  search: PanelSearch,
  { index, listed }: { index: number; listed: (path: string) => boolean },
): PanelSearch {
  return withTabShown(search, (search.tabs ?? []).filter(listed).at(index));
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

export function withView(search: PanelSearch, view: ReaderView): PanelSearch {
  return { ...search, dv: view === "source" ? "source" : undefined };
}

export function withOtherView(search: PanelSearch): PanelSearch {
  return withView(search, search.dv === "source" ? "rendered" : "source");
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

export function withVersionGone(
  search: PanelSearch,
  { files, next }: { files: readonly string[]; next: string | null },
): PanelSearch {
  const gone = search.tabs?.find((tab) => files.includes(tab));
  if (gone === undefined) return search;
  if (next === null) return withoutTab(search, gone);
  if (search.doc === gone) {
    return withTabSwapped(search, { from: gone, to: next });
  }
  return {
    ...search,
    tabs: search.tabs?.map((tab) => (tab === gone ? next : tab)),
  };
}

export function withTabSwapped(
  search: PanelSearch,
  { from, to }: { from: string; to: string },
): PanelSearch {
  const tabs = (search.tabs ?? []).flatMap((tab) => {
    if (tab === from) return [to];
    return tab === to ? [] : [tab];
  });
  return withTab({ ...search, tabs }, { path: to });
}
