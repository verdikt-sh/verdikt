import type { Task, TaskRunning } from "@repo/sdk";

import { messageOf } from "~/lib/messages";
import { readsOff } from "~/lib/missing-worktree";

export type PickedUpEnd = "archived" | "gone";

export type PickedUpEnding = { state: PickedUpEnd; memberName: string };

const ENDED_NOTES = {
  archived: "PICKED_UP.ARCHIVED",
  gone: "PICKED_UP.GONE",
} as const;

export function isPickedUp(task: Pick<Task, "pickedUp">): boolean {
  return task.pickedUp !== null;
}

export function pickedUpEndOf(
  task: Pick<Task, "pickedUp">,
): PickedUpEnd | null {
  const state = task.pickedUp?.memberTaskState;
  return state === "archived" || state === "gone" ? state : null;
}

export function takesNewSessions(task: Pick<Task, "pickedUp">): boolean {
  return pickedUpEndOf(task) === null;
}

export function pickedUpEndingOf(
  task: Pick<Task, "pickedUp">,
): PickedUpEnding | null {
  const state = pickedUpEndOf(task);
  return state === null || task.pickedUp === null
    ? null
    : { state, memberName: task.pickedUp.memberName };
}

export function endedNoteOf({ state, memberName }: PickedUpEnding): string {
  return messageOf(ENDED_NOTES[state], { memberName }).text;
}

export function pickedUpRunsOn(
  task: Pick<Task, "state" | "worktree" | "sessions">,
  running: TaskRunning | undefined,
): boolean {
  return (
    !readsOff(task, running) &&
    task.sessions.some((session) => session.state === "on")
  );
}
