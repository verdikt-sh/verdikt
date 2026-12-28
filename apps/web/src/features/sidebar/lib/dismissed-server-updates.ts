export type DismissedServerUpdates = Readonly<Record<string, string>>;

const STORAGE_KEY = "verdikt:dismissed-server-updates";

export function readDismissedServerUpdates(): DismissedServerUpdates {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "null",
    );
    if (typeof parsed !== "object" || parsed === null) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

export function writeDismissedServerUpdates(
  dismissed: DismissedServerUpdates,
): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dismissed));
  } catch {
    return;
  }
}
