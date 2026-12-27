import type { Task } from "@repo/sdk";

import { isPickedUp } from "~/lib/picked-up-task";

export const SIDEBAR_SECTIONS = [
  { key: "label:pinned", text: "Pinned" },
  { key: "label:tasks", text: "Tasks" },
  { key: "label:picked-up", text: "Teammates' tasks" },
] as const;

export type SidebarSectionKey = (typeof SIDEBAR_SECTIONS)[number]["key"];

export type SidebarGroupKey = "label:tasks" | "label:automations";

export function sidebarSectionOf(task: Task): SidebarSectionKey {
  if (isPickedUp(task)) return "label:picked-up";
  return task.pinned ? "label:pinned" : "label:tasks";
}

export function tasksInSidebarOrder(
  tasks: readonly Task[],
  runTaskIds: readonly string[] = [],
): Task[] {
  const runs = new Map(
    tasks
      .filter((task) => sidebarSectionOf(task) === "label:tasks")
      .map((task) => [task.id, task]),
  );
  const nested = new Set(runTaskIds.filter((id) => runs.has(id)));
  return [
    ...SIDEBAR_SECTIONS.flatMap(({ key }) =>
      tasks.filter(
        (task) => sidebarSectionOf(task) === key && !nested.has(task.id),
      ),
    ),
    ...[...nested].flatMap((id) => runs.get(id) ?? []),
  ];
}

export function firstInSidebar(
  tasks: readonly Task[],
  runTaskIds: readonly string[] = [],
): Task | undefined {
  return tasksInSidebarOrder(tasks, runTaskIds)[0];
}
