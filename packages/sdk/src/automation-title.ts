import { taskTitleOf } from "./task-title.js";

export const AUTOMATION_NAME_LENGTH = 100;

const SEPARATOR = " · ";

function padded(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

export function automationStampOf(at: Date): string {
  const day = [
    padded(at.getFullYear(), 4),
    padded(at.getMonth() + 1),
    padded(at.getDate()),
  ].join("-");
  return `${day} ${padded(at.getHours())}h${padded(at.getMinutes())}m`;
}

export function automationRunTitle(name: string, at: Date): string {
  const end = `${SEPARATOR}${automationStampOf(at)}`;
  return `${taskTitleOf(name, end.length)}${end}`;
}

export function isRunFound(at: Date, search: string): boolean {
  const words = search.trim().toLowerCase();
  return (
    words === "" || (/\d/u.test(words) && automationStampOf(at).includes(words))
  );
}
