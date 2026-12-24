const STORAGE_KEY = "verdikt:flow-conversations-folded";

export function readConversationsFolded(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeConversationsFolded(folded: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(folded));
  } catch {
    return;
  }
}
