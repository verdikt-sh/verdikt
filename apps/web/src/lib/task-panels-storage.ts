import type { ReadingScroll, TabMemory, TaskPanel } from "@repo/sdk/task-panel";

export type StoredTaskPanels = {
  panels: TaskPanel[];
  sent: Record<string, number>;
};

type FieldChecks<Value> = {
  readonly [Field in keyof Value]-?: (value: unknown) => boolean;
};

const STORAGE_KEY = "verdikt:task-panels";

const KEPT_TASKS = 50;

const PATH_MAX_LENGTH = 1024;

const WRITE_DELAY_MS = 400;

let waiting: StoredTaskPanels | null = null;

let timer: ReturnType<typeof setTimeout> | null = null;

function emptyPanels(): StoredTaskPanels {
  return { panels: [], sent: {} };
}

function isText(value: unknown): value is string {
  return typeof value === "string";
}

function isNumber(value: unknown): value is number {
  return Number.isFinite(value);
}

function orNull(check: (value: unknown) => boolean) {
  return (value: unknown): boolean => value === null || check(value);
}

function hasFields<Value>(
  value: unknown,
  checks: FieldChecks<Value>,
): value is Value {
  if (typeof value !== "object" || value === null) return false;
  const expected = Object.entries<(field: unknown) => boolean>(checks);
  return (
    Object.keys(value).length === expected.length &&
    expected.every(([field, check]) => check(Reflect.get(value, field)))
  );
}

const SCROLL_CHECKS: FieldChecks<ReadingScroll> = {
  x: isNumber,
  y: isNumber,
  fingerprint: isText,
};

const TAB_CHECKS: FieldChecks<TabMemory> = {
  path: (value) =>
    isText(value) && value !== "" && value.length <= PATH_MAX_LENGTH,
  view: orNull((value) => value === "source"),
  at: orNull(isText),
  lines: orNull(isText),
  scroll: orNull((value) => hasFields(value, SCROLL_CHECKS)),
  thread: orNull(isText),
};

const PANEL_CHECKS: FieldChecks<TaskPanel> = {
  taskId: (value) => isText(value) && value !== "",
  tabs: (value) =>
    Array.isArray(value) && value.every((tab) => hasFields(tab, TAB_CHECKS)),
  active: orNull(isText),
  full: (value) => typeof value === "boolean",
  dw: orNull(isNumber),
  search: orNull(isText),
  viewPosition: orNull((value) => isNumber(value) && value >= 0),
  lastSessionId: orNull(isText),
  savedAt: (value) =>
    isNumber(value) && Number.isSafeInteger(value) && value >= 0,
};

function readablePanels(value: unknown): TaskPanel[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    const panel: unknown =
      typeof entry === "object" && entry !== null
        ? { viewPosition: null, ...entry }
        : null;
    return hasFields(panel, PANEL_CHECKS) ? [panel] : [];
  });
}

function readableSent(value: unknown): Record<string, number> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return {};
  const sent: Record<string, number> = {};
  for (const [taskId, savedAt] of Object.entries(value)) {
    if (typeof savedAt === "number" && Number.isFinite(savedAt))
      sent[taskId] = savedAt;
  }
  return sent;
}

function bounded(stored: StoredTaskPanels): StoredTaskPanels {
  const panels = stored.panels
    .toSorted((first, second) => second.savedAt - first.savedAt)
    .slice(0, KEPT_TASKS);
  const sent: Record<string, number> = {};
  for (const panel of panels) {
    const savedAt = stored.sent[panel.taskId];
    if (savedAt !== undefined) sent[panel.taskId] = savedAt;
  }
  return { panels, sent };
}

export function readTaskPanels(): StoredTaskPanels {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "null",
    );
    if (typeof parsed !== "object" || parsed === null) return emptyPanels();
    const panels = readablePanels(Reflect.get(parsed, "panels"));
    const sent = readableSent(Reflect.get(parsed, "sent"));
    return bounded({ panels, sent });
  } catch {
    return emptyPanels();
  }
}

export function flushTaskPanels(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  const stored = waiting;
  waiting = null;
  if (stored === null) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded(stored)));
  } catch {
    return;
  }
}

globalThis.addEventListener("pagehide", flushTaskPanels);

export function writeTaskPanels(stored: StoredTaskPanels): void {
  waiting = stored;
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(flushTaskPanels, WRITE_DELAY_MS);
}
