import type { Task } from "@repo/sdk";

export function isInFolderOf(
  cwd: string,
  { worktree: { path } }: Task,
): boolean {
  return path !== null && (cwd === path || cwd.startsWith(`${path}/`));
}
