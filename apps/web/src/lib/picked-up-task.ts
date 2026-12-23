import type { Task } from "@repo/sdk";

import { firstNameOf } from "~/lib/member-document";
import { messageOf } from "~/lib/messages";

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

export function pickedUpTurns(task: Pick<Task, "pickedUp">): boolean {
  return pickedUpEndOf(task) === null;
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

export function memberTaskNoteOf(memberName: string): string {
  return messageOf("SESSION.ON_MEMBER_TASK", {
    firstName: firstNameOf(memberName),
  }).text;
}

export function pickedUpNoteOf(task: Pick<Task, "pickedUp">): string | null {
  return task.pickedUp === null
    ? null
    : memberTaskNoteOf(task.pickedUp.memberName);
}

export function endedNoteOf({ state, memberName }: PickedUpEnding): string {
  return messageOf(ENDED_NOTES[state], { memberName }).text;
}
