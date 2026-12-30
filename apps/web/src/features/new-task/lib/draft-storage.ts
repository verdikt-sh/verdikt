import type { Space } from "~/lib/in-space";

const KEPT_BY_AN_OLDER_VERSION = "verdikt:new-task-draft";

function keyOf(space: Space): string {
  return `${KEPT_BY_AN_OLDER_VERSION}:${space ?? "personal"}`;
}

export function readDraft(space: Space): string {
  try {
    return (
      localStorage.getItem(keyOf(space)) ??
      localStorage.getItem(KEPT_BY_AN_OLDER_VERSION) ??
      ""
    );
  } catch {
    return "";
  }
}

export function writeDraft(space: Space, text: string): void {
  try {
    localStorage.removeItem(KEPT_BY_AN_OLDER_VERSION);
    if (text === "") {
      localStorage.removeItem(keyOf(space));
    } else {
      localStorage.setItem(keyOf(space), text);
    }
  } catch {
    return;
  }
}
