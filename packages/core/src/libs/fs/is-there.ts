import { access } from "node:fs/promises";

import { isNotThere } from "@repo/core/libs/fs/fs-errors";

export async function isThere(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (isNotThere(error)) {
      return false;
    }
    throw error;
  }
}
