import type { TabMemory } from "@repo/sdk/task-panel";
import { create } from "zustand";

export type ClosedTab = { tab: TabMemory; index: number };

const REMEMBERED = 20;

const NONE: readonly ClosedTab[] = [];

const useClosedTabsStore = create<{
  byTask: Readonly<Record<string, readonly ClosedTab[]>>;
}>()(() => ({ byTask: {} }));

function closedIn(taskId: string): readonly ClosedTab[] {
  return useClosedTabsStore.getState().byTask[taskId] ?? NONE;
}

function keep(taskId: string, closed: readonly ClosedTab[]): void {
  useClosedTabsStore.setState(({ byTask }) => ({
    byTask: { ...byTask, [taskId]: closed },
  }));
}

export function rememberClosedTab(taskId: string, closed: ClosedTab): void {
  keep(
    taskId,
    [
      ...closedIn(taskId).filter(({ tab }) => tab.path !== closed.tab.path),
      closed,
    ].slice(-REMEMBERED),
  );
}

export function takeLastClosedTab(
  taskId: string,
  open: readonly string[],
): ClosedTab | null {
  const left = closedIn(taskId).filter(({ tab }) => !open.includes(tab.path));
  keep(taskId, left.slice(0, -1));
  return left.at(-1) ?? null;
}
