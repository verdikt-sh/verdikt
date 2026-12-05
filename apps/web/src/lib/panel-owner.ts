import {
  cleared,
  PANEL_KEYS,
  type PanelSearch,
  picked,
} from "~/lib/panel-search";
import {
  enterTask,
  lastTaskId,
  linkedPanel,
  memoryOf,
  panelOf,
  rememberLastSession,
  rememberPanel,
  takeArrival,
} from "~/lib/task-panels";

type Arrival = {
  taskId: string | null;
  sessionId: string | null;
  screen: string | undefined;
  search: PanelSearch;
  cause: "enter" | "stay" | "preload";
  preload: boolean;
  entry: string | undefined;
};

const visitedEntries = new Set<string>();

let currentEntry: string | undefined;

const SESSION_SCREEN = "/tasks/$taskId/sessions/$sessionId";

const TASK_VIEW_SCREENS = new Set(["/tasks/$taskId", "/tasks/$taskId/"]);

function isHistoryStep(arrival: Arrival): boolean {
  const { entry } = arrival;
  const previous = currentEntry;
  currentEntry = entry;
  if (entry === undefined || entry === previous) return false;
  if (visitedEntries.has(entry)) return true;
  visitedEntries.add(entry);
  return false;
}

function samePanel(first: PanelSearch, second: PanelSearch): boolean {
  return (
    JSON.stringify(picked(first, PANEL_KEYS)) ===
    JSON.stringify(picked(second, PANEL_KEYS))
  );
}

function lastSessionOn(arrival: Arrival): string | null | undefined {
  if (arrival.screen === SESSION_SCREEN) return arrival.sessionId;
  return arrival.screen !== undefined && TASK_VIEW_SCREENS.has(arrival.screen)
    ? null
    : undefined;
}

export function keepTabsInTheirTask(arrival: Arrival): PanelSearch | null {
  const { taskId } = arrival;
  if (arrival.preload || arrival.cause === "preload" || taskId === null) {
    return null;
  }
  const next = panelOnArrival(taskId, arrival);
  const lastSessionId = lastSessionOn(arrival);
  if (lastSessionId !== undefined) rememberLastSession(taskId, lastSessionId);
  return next;
}

function panelOnArrival(taskId: string, arrival: Arrival): PanelSearch | null {
  const { search } = arrival;
  const last = lastTaskId();
  const path = takeArrival(taskId);
  const step = isHistoryStep(arrival);
  if (last === taskId && arrival.cause === "stay" && path === null && !step) {
    rememberPanel(taskId, search);
    return null;
  }
  const memory = memoryOf(taskId);
  enterTask(taskId);
  if (path === null && memory === null && (last === null || last === taskId)) {
    rememberPanel(taskId, search);
    return null;
  }
  const kept = memory === null ? {} : panelOf(memory);
  const keys = path === null ? kept : linkedPanel(taskId, path);
  rememberPanel(taskId, keys);
  return samePanel(search, keys)
    ? null
    : { ...search, ...cleared(PANEL_KEYS), ...keys };
}
