import { open, rm, stat } from "node:fs/promises";

import type {
  ConversationFilePort,
  FileSpan,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";

function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}

export class NodeConversationFileAdapter implements ConversationFilePort {
  public async size(file: string): Promise<number | null> {
    try {
      const found = await stat(file);
      return found.isFile() ? found.size : null;
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  }

  public remove(path: string): Promise<void> {
    return rm(path, { recursive: true, force: true });
  }

  public async read(
    file: string,
    { start, length }: FileSpan,
  ): Promise<Uint8Array> {
    const handle = await open(file, "r");
    try {
      const buffer = new Uint8Array(length);
      let filled = 0;
      while (filled < length) {
        const { bytesRead } = await handle.read(
          buffer,
          filled,
          length - filled,
          start + filled,
        );
        if (bytesRead === 0) {
          break;
        }
        filled += bytesRead;
      }
      return buffer.subarray(0, filled);
    } finally {
      await handle.close();
    }
  }
}
