type ClosedChoices = Readonly<Record<string, readonly string[]>>;

const STORAGE_KEY = "verdikt:closed-choices";

const KEPT_TASKS = 200;

let closed: ClosedChoices | null = null;

function isSteps(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((step) => typeof step === "string")
  );
}

function readClosed(): ClosedChoices {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "null",
    );
    if (typeof parsed !== "object" || parsed === null) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string[]] =>
        isSteps(entry[1]),
      ),
    );
  } catch {
    return {};
  }
}

export function closedChoicesOf(taskId: string): readonly string[] {
  closed ??= readClosed();
  return closed[taskId] ?? [];
}

export function rememberClosedChoices(
  taskId: string,
  steps: readonly string[],
): void {
  closed ??= readClosed();
  const others = Object.entries(closed).filter(([id]) => id !== taskId);
  closed = Object.fromEntries([
    ...others.slice(1 - KEPT_TASKS),
    ...(steps.length === 0 ? [] : [[taskId, steps] as const]),
  ]);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(closed));
  } catch {
    return;
  }
}
