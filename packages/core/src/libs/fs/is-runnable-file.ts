import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";

export async function isRunnableFile(path: string): Promise<boolean> {
  try {
    const [found] = await Promise.all([
      stat(path),
      access(path, constants.X_OK),
    ]);
    return found.isFile();
  } catch {
    return false;
  }
}
