type ConversationKind = "flow" | "tool";

function storageKeyOf(kind: ConversationKind): string {
  return `verdikt:${kind}-conversations-folded`;
}

export function readConversationsFolded(kind: ConversationKind): boolean {
  try {
    return localStorage.getItem(storageKeyOf(kind)) === "true";
  } catch {
    return false;
  }
}

export function writeConversationsFolded(
  kind: ConversationKind,
  folded: boolean,
): void {
  try {
    localStorage.setItem(storageKeyOf(kind), String(folded));
  } catch {
    return;
  }
}
