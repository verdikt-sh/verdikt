import type { Task } from "@repo/sdk";

import { isPickedUp } from "~/lib/picked-up-task";

export const SIDEBAR_SECTIONS = [
  { key: "label:pinned", text: "Pinned" },
  { key: "label:tasks", text: "Tasks" },
  { key: "label:picked-up", text: "Teammates' tasks" },
] as const;

export type SidebarSectionKey = (typeof SIDEBAR_SECTIONS)[number]["key"];

export function sidebarSectionOf(task: Task): SidebarSectionKey {
  if (isPickedUp(task)) return "label:picked-up";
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
