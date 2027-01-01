import {
  open,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import {
  exists,
  FILE_MODE,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-files.client";
import { gunzipped } from "@repo/core/modules/session/adapters/conversation-store/conversation-sides.client";
import {
  type ConversationManifest,
  conversationManifestSchema,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.schema";

const MANIFEST = "manifest.json";

export interface KeptCopy {
  sessionId: string;
  manifest: ConversationManifest;
}

function jsonOf(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
}

export async function continuesKept(
  file: string,
  kept: string,
): Promise<boolean> {
  const handle = await open(file);
  try {
    let position = 0;
    for await (const piece of gunzipped(kept)) {
      const there = Buffer.alloc(piece.length);
      const { bytesRead } = await handle.read(there, 0, piece.length, position);
      if (bytesRead < piece.length || !there.equals(piece)) {
        return false;
      }
      position += piece.length;
    }
    return true;
  } finally {
    await handle.close();
  }
}

export class KeptCopies {
  public constructor(private readonly root: string) {}

  public folderOf(sessionId: string): string {
    return join(this.root, sessionId);
  }

  public async names(): Promise<string[]> {
    return (await exists(this.root)) ? readdir(this.root) : [];
  }

  public async all(): Promise<KeptCopy[]> {
    return this.read(await this.names());
  }

  public async manifestOf(
    sessionId: string,
  ): Promise<ConversationManifest | null> {
    let text: string;
    try {
      text = await readFile(join(this.folderOf(sessionId), MANIFEST), "utf8");
    } catch {
      return null;
    }
    const parsed = conversationManifestSchema.safeParse(jsonOf(text));
    return parsed.success ? parsed.data : null;
  }

  public async switchTo(
    sessionId: string,
    manifest: ConversationManifest,
  ): Promise<void> {
    const path = join(this.folderOf(sessionId), MANIFEST);
    const temporary = `${path}.${String(process.pid)}.tmp`;
    await writeFile(temporary, JSON.stringify(manifest), { mode: FILE_MODE });
    await rename(temporary, path);
  }

  public async sweep(sessionId: string): Promise<void> {
    const copy = (await this.manifestOf(sessionId))?.copy ?? null;
    if (copy === null) {
      return;
    }
    const folder = this.folderOf(sessionId);
    for (const name of await readdir(folder)) {
      if (name !== MANIFEST && name !== copy) {
        await rm(join(folder, name), { recursive: true, force: true });
      }
    }
  }

  public async remove(sessionId: string): Promise<void> {
    await rm(this.folderOf(sessionId), { recursive: true, force: true });
  }

  private async read(sessionIds: readonly string[]): Promise<KeptCopy[]> {
    const read = await inBatches(sessionIds, {
      size: FILE_READS_AT_ONCE,
      map: async (sessionId) => {
        const manifest = await this.manifestOf(sessionId);
        return manifest === null ? [] : [{ sessionId, manifest }];
      },
    });
    return read.flat();
  }
}
