import { open } from "node:fs/promises";

import { isMissing } from "@repo/core/libs/fs/fs-errors";

const NOT_FOR_FOLDERS: ReadonlySet<unknown> = new Set([
  "EISDIR",
  "EINVAL",
  "ENOTSUP",
  "EPERM",
]);

function isNotForFolders(error: unknown): boolean {
  return (
    isMissing(error) ||
    (error instanceof Error && NOT_FOR_FOLDERS.has(Reflect.get(error, "code")))
  );
}

export async function syncFolders(folders: Iterable<string>): Promise<void> {
  for (const folder of new Set(folders)) {
    try {
      await using handle = await open(folder, "r");
      await handle.sync();
    } catch (error) {
      if (!isNotForFolders(error)) {
        throw error;
      }
    }
  }
}
