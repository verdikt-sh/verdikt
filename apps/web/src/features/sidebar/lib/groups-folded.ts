const STORAGE_KEY = "verdikt:sidebar-folded";

const KEPT_AT_MOST = 200;

const KEPT = /^(?:label|automation):/u;

export function readGroupsFolded(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(kept)
      ? kept.filter((key) => typeof key === "string")
      : [];
  } catch {
    return [];
  }
}

export function isGroupKey(key: string | null): boolean {
  return key !== null && KEPT.test(key);
}

export function writeGroupsFolded(folded: ReadonlySet<string>): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([...folded].filter(isGroupKey).slice(-KEPT_AT_MOST)),
    );
  } catch {
    return;
  }
}
