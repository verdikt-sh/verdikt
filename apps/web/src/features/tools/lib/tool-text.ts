import type { ToolInput } from "@repo/sdk";

export function folderOf(name: string): string | null {
  const end = name.lastIndexOf("/");
  return end === -1 ? null : name.slice(0, end);
}

export function ownNameOf(name: string): string {
  return name.slice(name.lastIndexOf("/") + 1);
}

export function rangeText({
  min,
  max,
}: Pick<ToolInput, "min" | "max">): string | null {
  if (min !== null && max !== null) {
    return `From ${String(min)} to ${String(max)}`;
  }
  if (min !== null) return `At least ${String(min)}`;
  return max === null ? null : `At most ${String(max)}`;
}
