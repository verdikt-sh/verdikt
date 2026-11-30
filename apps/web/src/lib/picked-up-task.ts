import type { Task } from "@repo/sdk";

export function isPickedUp(task: Pick<Task, "pickedUp">): boolean {
  return task.pickedUp !== null;
}
