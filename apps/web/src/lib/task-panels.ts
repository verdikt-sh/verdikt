import type { ReadingScroll, TabMemory, TaskPanel } from "@repo/sdk/task-panel";
import { isVariantDir, variantPathOf } from "@repo/sdk/variant-path";
import { create } from "zustand";

import { sameDocument } from "~/lib/document-name";
import {
  cleared,
  type PanelSearch,
  type PanelTab,
  PLACE_KEYS,
  type TabPlace,
} from "~/lib/panel-search";
import {
  flushTaskPanels,
  readTaskPanels,
  writeTaskPanels,
} from "~/lib/task-panels-storage";

type Arrival = { taskId: string; path: string };

export type TaskTab = { taskId: string; path: string };

type TaskPanelsState = {
  panels: Record<string, TaskPanel>;
  sent: Record<string, number>;
  lastTaskId: string | null;
  arrival: Arrival | null;
  merged: boolean;
  touched: Record<string, true>;
};

function seeded(): TaskPanelsState {
  const stored = readTaskPanels();
  return {
    panels: Object.fromEntries(
      stored.panels.map((panel) => [panel.taskId, panel]),
    ),
    sent: stored.sent,
    lastTaskId: null,
    arrival: null,
    merged: false,
    touched: {},
  };
}

const useTaskPanelsStore = create<TaskPanelsState>()(() => seeded());

useTaskPanelsStore.subscribe((state, previous) => {
  if (state.panels === previous.panels && state.sent === previous.sent) return;
  writeTaskPanels({ panels: Object.values(state.panels), sent: state.sent });
});

function frontTab(
  path: string,
  {
    search,
    previous,
  }: { search: PanelSearch; previous: TabMemory | undefined },
): TabMemory {
  return {
    path,
    view: search.dv ?? null,
    at: search.at ?? null,
    lines: search.lines ?? null,
    scroll: previous?.scroll ?? null,
    thread: previous?.thread ?? null,
  };
}

function placeOf(tab: TabMemory): TabPlace {
  const place: TabPlace = {};
  if (tab.at !== null) place.at = tab.at;
  if (tab.view !== null) place.dv = tab.view;
  if (tab.lines !== null) place.lines = tab.lines;
  return place;
}

function hiddenTab(path: string, previous: TabMemory | undefined): TabMemory {
  return (
    previous ?? {
      path,
      view: null,
      at: null,
      lines: null,
      scroll: null,
      thread: null,
    }
  );
}

function tabsFrom(
  search: PanelSearch,
  previous: TaskPanel | undefined,
): TabMemory[] {
  const known = new Map(previous?.tabs.map((tab) => [tab.path, tab]));
  return (search.tabs ?? []).map((path) =>
    path === search.doc
      ? frontTab(path, { search, previous: known.get(path) })
      : hiddenTab(path, known.get(path)),
  );
}

function sameContent(first: TaskPanel, second: TaskPanel): boolean {
  return (
    JSON.stringify({ ...first, savedAt: 0 }) ===
    JSON.stringify({ ...second, savedAt: 0 })
  );
}

function isUnsent(
  panel: TaskPanel,
  sent: Readonly<Record<string, number>>,
): boolean {
  const known = sent[panel.taskId];
  return known === undefined || known < panel.savedAt;
}

export function memoryOf(taskId: string): TaskPanel | null {
  return useTaskPanelsStore.getState().panels[taskId] ?? null;
}

export function panelOf(memory: TaskPanel): PanelSearch {
  const front =
    memory.tabs.find((tab) => tab.path === memory.active) ?? memory.tabs[0];
  if (front === undefined) return {};
  const panel: PanelSearch = {
    tabs: memory.tabs.map((tab) => tab.path),
    doc: front.path,
  };
  if (memory.dw !== null) panel.dw = memory.dw;
  if (memory.full) panel.full = true;
  if (front.at !== null) panel.at = front.at;
  if (front.view !== null) panel.dv = front.view;
  if (front.lines !== null) panel.lines = front.lines;
  return panel;
}

function sameTab(path: string, other: string): boolean {
  return (
    path === other ||
    sameDocument(path, other) ||
    (isVariantDir(path) &&
      isVariantDir(other) &&
      variantPathOf(path)?.step === variantPathOf(other)?.step)
  );
}

export function withPath(tabs: readonly string[], path: string): string[] {
  const at = tabs.findIndex((tab) => sameTab(tab, path));
  if (at === -1) return [...tabs, path];
  return tabs.flatMap((tab, index) => {
    if (index === at) return [path];
    return sameTab(tab, path) ? [] : [tab];
  });
}

export function linkedPanel(taskId: string, path: string): PanelSearch {
  const memory = memoryOf(taskId);
  const kept = memory === null ? {} : panelOf(memory);
  const tabs = kept.tabs ?? [];
  const tab = memory?.tabs.find((known) => known.path === path);
  const panel: PanelSearch = {
    tabs: withPath(tabs, path),
    doc: path,
    ...(tab === undefined ? {} : placeOf(tab)),
  };
  if (kept.dw !== undefined) panel.dw = kept.dw;
  return panel;
}

function emptyPanel(taskId: string): TaskPanel {
  return {
    taskId,
    tabs: [],
    active: null,
    full: false,
    dw: null,
    search: null,
    viewPosition: null,
    lastSessionId: null,
    savedAt: 0,
  };
}

function save(next: TaskPanel): void {
  const previous = memoryOf(next.taskId);
  if (previous !== null && sameContent(previous, next)) return;
  const saved = {
    ...next,
    savedAt: Math.max(Date.now(), (previous?.savedAt ?? 0) + 1),
  };
  useTaskPanelsStore.setState((state) => ({
    panels: { ...state.panels, [next.taskId]: saved },
    touched: { ...state.touched, [next.taskId]: true },
  }));
}

function changeTab(tab: TaskTab, change: Partial<TabMemory>): void {
  const memory = memoryOf(tab.taskId);
  if (memory?.tabs.some((known) => known.path === tab.path) !== true) return;
  save({
    ...memory,
    tabs: memory.tabs.map((known) =>
      known.path === tab.path ? { ...known, ...change } : known,
    ),
  });
}

export function restoreTab(taskId: string, tab: TabMemory): void {
  const memory = memoryOf(taskId) ?? emptyPanel(taskId);
  save({
    ...memory,
    tabs: [...memory.tabs.filter(({ path }) => path !== tab.path), tab],
  });
}

export function rememberPanel(taskId: string, search: PanelSearch): void {
  const previous = memoryOf(taskId) ?? undefined;
  const tabs = tabsFrom(search, previous);
  if (previous === undefined && tabs.length === 0) return;
  const shown = tabs.length > 0;
  save({
    ...(previous ?? emptyPanel(taskId)),
    tabs,
    active: shown ? (search.doc ?? null) : null,
    full: shown && search.full === true,
    dw: shown ? (search.dw ?? null) : null,
  });
}

export function recalledTab(tab: TaskTab): TabPlace {
  const known = memoryOf(tab.taskId)?.tabs.find(
    (candidate) => candidate.path === tab.path,
  );
  return known === undefined ? {} : placeOf(known);
}

export function withTab<Search extends PanelSearch>(
  search: Search,
  tab: PanelTab,
): Search & PanelSearch {
  const tabs = search.tabs ?? [];
  const taskId = lastTaskId();
  const recalled =
    taskId === null ? {} : recalledTab({ taskId, path: tab.path });
  const place: TabPlace =
    tab.lines === undefined
      ? recalled
      : { ...recalled, at: undefined, lines: tab.lines };
  return {
    ...search,
    tabs: withPath(tabs, tab.path),
    doc: tab.path,
    ...cleared(PLACE_KEYS),
    ...place,
  };
}

export function readerKeyOf(tab: TaskTab): string {
  return `${tab.taskId}\n${tab.path}`;
}

function tabOfReaderKey(key: string): TaskTab | null {
  const cut = key.indexOf("\n");
  return cut === -1
    ? null
    : { taskId: key.slice(0, cut), path: key.slice(cut + 1) };
}

export function rememberReadingScroll(
  key: string,
  scroll: ReadingScroll,
): void {
  const tab = tabOfReaderKey(key);
  if (tab !== null) changeTab(tab, { scroll });
}

export function keptReadingScroll(key: string): ReadingScroll | null {
  const tab = tabOfReaderKey(key);
  if (tab === null) return null;
  return (
    memoryOf(tab.taskId)?.tabs.find((known) => known.path === tab.path)
      ?.scroll ?? null
  );
}

export function rememberThread(key: string, threadId: string | null): void {
  const tab = tabOfReaderKey(key);
  if (tab !== null) changeTab(tab, { thread: threadId });
}

export function keptThread(key: string): string | null {
  const tab = tabOfReaderKey(key);
  if (tab === null) return null;
  return (
    memoryOf(tab.taskId)?.tabs.find((known) => known.path === tab.path)
      ?.thread ?? null
  );
}

export function rememberFileSearch(taskId: string, query: string): void {
  const memory = memoryOf(taskId);
  const search = query === "" ? null : query;
  if (memory === null && search === null) return;
  save({ ...(memory ?? emptyPanel(taskId)), search });
}

export function keptFileSearch(taskId: string): string {
  return memoryOf(taskId)?.search ?? "";
}

export function rememberViewPosition(taskId: string, top: number): void {
  const memory = memoryOf(taskId);
  const viewPosition = top > 0 ? top : null;
  if (memory === null && viewPosition === null) return;
  save({ ...(memory ?? emptyPanel(taskId)), viewPosition });
}

export function keptViewPosition(taskId: string): number | null {
  return memoryOf(taskId)?.viewPosition ?? null;
}

export function useLastSessionId(taskId: string): string | null {
  return useTaskPanelsStore(
    (state) => state.panels[taskId]?.lastSessionId ?? null,
  );
}

export function rememberLastSession(
  taskId: string,
  sessionId: string | null,
): void {
  const memory = memoryOf(taskId);
  if (memory === null && sessionId === null) return;
  save({ ...(memory ?? emptyPanel(taskId)), lastSessionId: sessionId });
}

export function mergeTaskPanels(copies: readonly TaskPanel[]): void {
  useTaskPanelsStore.setState((state) => {
    if (state.merged) return state;
    const panels = { ...state.panels };
    const sent = { ...state.sent };
    const held = new Set(copies.map((copy) => copy.taskId));
    for (const [taskId, panel] of Object.entries(state.panels)) {
      if (!held.has(taskId) && !isUnsent(panel, state.sent)) {
        Reflect.deleteProperty(panels, taskId);
        Reflect.deleteProperty(sent, taskId);
      }
    }
    for (const copy of copies) {
      sent[copy.taskId] = Math.max(sent[copy.taskId] ?? 0, copy.savedAt);
      const local = panels[copy.taskId];
      const onScreen =
        copy.taskId === state.lastTaskId && state.touched[copy.taskId] === true;
      if (local !== undefined && local.savedAt >= copy.savedAt) continue;
      panels[copy.taskId] =
        onScreen && local !== undefined
          ? { ...local, savedAt: copy.savedAt + 1 }
          : copy;
    }
    return { panels, sent, merged: true };
  });
}

export function hostPanelsMerged(): boolean {
  return useTaskPanelsStore.getState().merged;
}

export function unsentTaskPanels(): TaskPanel[] {
  const { panels, sent } = useTaskPanelsStore.getState();
  return Object.values(panels).filter((panel) => isUnsent(panel, sent));
}

export function markTaskPanelSent(panel: TaskPanel): void {
  useTaskPanelsStore.setState((state) => ({
    sent: {
      ...state.sent,
      [panel.taskId]: Math.max(state.sent[panel.taskId] ?? 0, panel.savedAt),
    },
  }));
}

export function onTaskPanelsChange(listener: () => void): () => void {
  return useTaskPanelsStore.subscribe((state, previous) => {
    if (state.panels !== previous.panels) listener();
  });
}

export function lastTaskId(): string | null {
  return useTaskPanelsStore.getState().lastTaskId;
}

export function enterTask(taskId: string): void {
  const left = lastTaskId();
  useTaskPanelsStore.setState({ lastTaskId: taskId });
  if (left !== null && left !== taskId) flushTaskPanels();
}

export function awaitArrival(arrival: Arrival): void {
  useTaskPanelsStore.setState({ arrival });
}

export function takeArrival(taskId: string): string | null {
  const { arrival } = useTaskPanelsStore.getState();
  if (arrival === null) return null;
  useTaskPanelsStore.setState({ arrival: null });
  return arrival.taskId === taskId ? arrival.path : null;
}
