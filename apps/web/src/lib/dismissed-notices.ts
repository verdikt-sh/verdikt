import { create } from "zustand";

export type DismissedNotices = Readonly<Record<string, string>>;

type DismissedNoticesState = {
  dismissed: DismissedNotices;
  actions: { dismiss: (orgId: string, notice: string) => void };
};

function readDismissed(storageKey: string): DismissedNotices {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(storageKey) ?? "null",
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

function writeDismissed(storageKey: string, dismissed: DismissedNotices): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(dismissed));
  } catch {
    return;
  }
}

export function createDismissedNotices(storageKey: string) {
  return create<DismissedNoticesState>()((set, get) => ({
    dismissed: readDismissed(storageKey),
    actions: {
      dismiss: (orgId, notice) => {
        const dismissed = { ...get().dismissed, [orgId]: notice };
        set({ dismissed });
        writeDismissed(storageKey, dismissed);
      },
    },
  }));
}
