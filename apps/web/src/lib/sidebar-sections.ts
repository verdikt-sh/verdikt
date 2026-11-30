import type { Task } from "@repo/sdk";

export const SIDEBAR_SECTIONS = [
  { key: "label:pinned", text: "Pinned" },
  { key: "label:tasks", text: "Tasks" },
  { key: "label:picked-up", text: "Picked up" },
] as const;

export type SidebarSectionKey = (typeof SIDEBAR_SECTIONS)[number]["key"];

export function sidebarSectionOf(task: Task): SidebarSectionKey {
  if (task.pickedUp !== null) return "label:picked-up";
  return task.pinned ? "label:pinned" : "label:tasks";
}

export function tasksInSidebarOrder(tasks: readonly Task[]): Task[] {
  return SIDEBAR_SECTIONS.flatMap(({ key }) =>
    tasks.filter((task) => sidebarSectionOf(task) === key),
  );
}

export function firstInSidebar(tasks: readonly Task[]): Task | undefined {
  return tasksInSidebarOrder(tasks)[0];
}
