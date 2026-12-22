export type FlowView = "list" | "graph";

type Kept = [taskId: string, view: FlowView][];

const STORAGE_KEY = "verdikt:flow-views";

const KEPT_TASKS = 50;

const DEFAULT_FLOW_VIEW: FlowView = "list";

function isFlowView(value: unknown): value is FlowView {
  return value === "list" || value === "graph";
}

function readKept(): Kept {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "[]",
    );
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry: unknown): Kept => {
      if (!Array.isArray(entry)) return [];
      const taskId: unknown = entry[0];
      const view: unknown = entry[1];
      return typeof taskId === "string" && isFlowView(view)
        ? [[taskId, view]]
        : [];
    });
  } catch {
    return [];
  }
}

export function readFlowView(taskId: string): FlowView {
  return readKept().find(([kept]) => kept === taskId)?.[1] ?? DEFAULT_FLOW_VIEW;
}

export function writeFlowView(taskId: string, view: FlowView): void {
  const latest: Kept[number] = [taskId, view];
  const kept: Kept = [
    latest,
    ...readKept().filter(([other]) => other !== taskId),
  ].slice(0, KEPT_TASKS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
  } catch {
    return;
  }
}
