import type { Task } from "@repo/sdk";

export type PickedUpEnd = "archived" | "gone";

export function isPickedUp(task: Pick<Task, "pickedUp">): boolean {
  return task.pickedUp !== null;
}

export function pickedUpEndOf(
  task: Pick<Task, "pickedUp">,
): PickedUpEnd | null {
  const state = task.pickedUp?.memberTaskState;
  return state === "archived" || state === "gone" ? state : null;
}

export function pickedUpEndingOf(
  task: Pick<Task, "pickedUp">,
): { state: PickedUpEnd; memberName: string } | null {
  const state = pickedUpEndOf(task);
  return state === null || task.pickedUp === null
    ? null
    : { state, memberName: task.pickedUp.memberName };
}
