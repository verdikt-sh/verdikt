export type DismissedAlerts = Readonly<Record<string, string>>;

const STORAGE_KEY = "verdikt:dismissed-storage-alerts";

export function readDismissedAlerts(): DismissedAlerts {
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

export function writeDismissedAlerts(dismissed: DismissedAlerts): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dismissed));
  } catch {
    return;
  }
}

export function isDismissed(
  since: string,
  dismissed: string | undefined,
): boolean {
  return dismissed !== undefined && Date.parse(dismissed) >= Date.parse(since);
}
