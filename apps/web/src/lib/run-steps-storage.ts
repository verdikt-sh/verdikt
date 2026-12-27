const STORAGE_KEY = "verdikt:run-steps-folded";

const KEPT_TASKS = 50;

function readKept(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(kept)
      ? kept.filter((taskId) => typeof taskId === "string")
      : [];
  } catch {
    return [];
  }
}

export function readStepsFolded(taskId: string): boolean {
  return readKept().includes(taskId);
}

export function writeStepsFolded(taskId: string, folded: boolean): void {
  const others = readKept().filter((other) => other !== taskId);
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        folded ? [taskId, ...others].slice(0, KEPT_TASKS) : others,
      ),
    );
  } catch {
    return;
  }
}
