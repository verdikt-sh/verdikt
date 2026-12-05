import { type TaskPanel, taskPanelSchema } from "@repo/sdk/task-panel";

export type StoredTaskPanels = {
  panels: TaskPanel[];
  sent: Record<string, number>;
};

const STORAGE_KEY = "verdikt:task-panels";

const KEPT_TASKS = 50;

const WRITE_DELAY_MS = 400;

let waiting: StoredTaskPanels | null = null;

let timer: ReturnType<typeof setTimeout> | null = null;

function emptyPanels(): StoredTaskPanels {
  return { panels: [], sent: {} };
}

function readablePanels(value: unknown): TaskPanel[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    const read = taskPanelSchema.safeParse(entry);
    return read.success ? [read.data] : [];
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
