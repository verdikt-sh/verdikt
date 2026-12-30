import { randomUUID } from "node:crypto";
import {
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { lastFileLines } from "@repo/core/libs/fs/file-lines";
import {
  carryConversation,
  copyWholeLines,
  exists,
  FILE_MODE,
  filesUnder,
  gunzippedEnd,
  gunzipTo,
  gzipTo,
  regularFile,
  type SourceFile,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-files.client";
import {
  CONVERSATION_STORE_LIMITS,
  type ConversationStoreLimits,
  isUnchanged,
  TOOL_RESULTS_FOLDER,
  toolResultsFit,
  toolResultsOf,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  ConversationCopy,
  ConversationDestination,
  ConversationEnd,
  ConversationEndRead,
  ConversationPlace,
  ConversationStorePort,
  KeptConversation,
  PutBackConversation,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  CONVERSATION_MANIFEST_VERSION,
  type ConversationManifest,
  conversationManifestSchema,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.schema";

const MANIFEST = "manifest.json";
const CONVERSATION_COPY = "conversation.jsonl.gz";
const COMPRESSED = ".gz";

export interface FileConversationStoreOptions {
  root: string;
  limits?: ConversationStoreLimits;
}

interface KeptCopy {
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

export class FileConversationStoreAdapter implements ConversationStorePort {
  private readonly limits: ConversationStoreLimits;
  private keeping: Promise<unknown> = Promise.resolve();
  private readonly puttingBack = new Map<string, number>();
  private readonly bytesOf = new Map<string, number>();

  public constructor(private readonly options: FileConversationStoreOptions) {
    this.limits = options.limits ?? CONVERSATION_STORE_LIMITS;
  }

  public keep(
    sessionId: string,
    copy: ConversationCopy,
  ): Promise<KeptConversation> {
    const done = this.keeping.then(() => this.keepNow(sessionId, copy));
    this.keeping = done.catch(() => null);
    return done;
  }

  public async putBack(
    sessionId: string,
    place: ConversationPlace,
  ): Promise<PutBackConversation> {
    this.puttingBack.set(sessionId, (this.puttingBack.get(sessionId) ?? 0) + 1);
    try {
      return await this.putBackNow(sessionId, place);
    } finally {
      const left = (this.puttingBack.get(sessionId) ?? 1) - 1;
      if (left === 0) {
        this.puttingBack.delete(sessionId);
      } else {
        this.puttingBack.set(sessionId, left);
      }
    }
  }

  public carry(
    from: ConversationPlace,
    to: ConversationDestination,
  ): Promise<void> {
    return carryConversation(from, to);
  }

  public putBackFrom(from: string, place: ConversationPlace): Promise<void> {
    return copyWholeLines(from, place.file);
  }

  public async held(
    places: ReadonlyMap<string, ConversationPlace>,
  ): Promise<ReadonlySet<string>> {
    const found = await inBatches([...places], {
      size: FILE_READS_AT_ONCE,
      map: async ([sessionId, place]) =>
        (await regularFile(place.file)) !== null ||
        (await this.copyOf(sessionId, place)) !== null
          ? [sessionId]
          : [],
    });
    return new Set(found.flat());
  }

  public async lastLines(
    sessionId: string,
    { place, maxBytes }: ConversationEndRead,
  ): Promise<ConversationEnd | null> {
    const source = await regularFile(place.file);
    if (source !== null) {
      return {
        lines: await lastFileLines(place.file, { maxBytes }),
        whole: source.size <= maxBytes,
      };
    }
    const copy = await this.copyOf(sessionId, place);
    return copy === null ? null : gunzippedEnd(copy, maxBytes);
  }

  public async realPath(path: string): Promise<string | null> {
    try {
      return await realpath(path);
    } catch {
      return null;
    }
  }

  private async copyOf(
    sessionId: string,
    { conversationId }: ConversationPlace,
  ): Promise<string | null> {
    const manifest = await this.manifestOf(sessionId);
    if (manifest?.conversationId !== conversationId) {
      return null;
    }
    const copy = join(
      this.folderOf(sessionId),
      manifest.copy,
      CONVERSATION_COPY,
    );
    return (await regularFile(copy)) === null ? null : copy;
  }

  private async putBackNow(
    sessionId: string,
    place: ConversationPlace,
  ): Promise<PutBackConversation> {
    const manifest = await this.manifestOf(sessionId);
    const copy =
      manifest?.conversationId === place.conversationId
        ? join(this.folderOf(sessionId), manifest.copy)
        : null;
    if (await exists(place.file)) {
      if (copy !== null) {
        await this.putToolResultsBack(copy, place);
      }
      return "present";
    }
    if (copy === null) {
      return "no-copy";
    }
    await gunzipTo(join(copy, CONVERSATION_COPY), place.file);
    await this.putToolResultsBack(copy, place);
    return "put-back";
  }

  private async keepNow(
    sessionId: string,
    { place, at }: ConversationCopy,
  ): Promise<KeptConversation> {
    const source = await regularFile(place.file);
    if (source === null) {
      return "absent";
    }
    if (source.size > this.limits.conversationBytes) {
      return "too-large";
    }
    const manifest = await this.manifestOf(sessionId);
    if (
      isUnchanged(
        manifest === null
          ? null
          : {
              conversationId: manifest.conversationId,
              file: manifest.file,
              ...manifest.source,
            },
        { ...place, ...source },
      )
    ) {
      return "unchanged";
    }
    const folder = this.folderOf(sessionId);
    const copy = randomUUID();
    const target = join(folder, copy);
    try {
      const bytes = await this.copied(place, target);
      await this.writeManifest(sessionId, {
        version: CONVERSATION_MANIFEST_VERSION,
        conversationId: place.conversationId,
        file: place.file,
        copy,
        copiedAt: at.toISOString(),
        source: { size: source.size, mtimeMs: source.mtimeMs },
        bytes,
      });
      this.bytesOf.set(sessionId, bytes);
    } catch (error) {
      await rm(target, { recursive: true, force: true });
      throw error;
    }
    await this.sweep(folder, copy);
    await this.evict(sessionId);
    return "kept";
  }

  private async copied(
    place: ConversationPlace,
    target: string,
  ): Promise<number> {
    let bytes = await gzipTo(place.file, join(target, CONVERSATION_COPY));
    for (const result of await this.toolResultsToCopy(place)) {
      const added = await gzipTo(
        result.path,
        join(
          target,
          TOOL_RESULTS_FOLDER,
          `${result.relativePath}${COMPRESSED}`,
        ),
      );
      bytes += added;
    }
    return bytes;
  }

  private async toolResultsToCopy(
    place: ConversationPlace,
  ): Promise<SourceFile[]> {
    const files = await filesUnder(toolResultsOf(place));
    return toolResultsFit(
      files.map((file) => file.size),
      this.limits,
    )
      ? files
      : [];
  }

  private async putToolResultsBack(
    copy: string,
    place: ConversationPlace,
  ): Promise<void> {
    const files = await filesUnder(join(copy, TOOL_RESULTS_FOLDER));
    const target = toolResultsOf(place);
    if (files.length === 0 || (await exists(target))) {
      return;
    }
    const staging = `${target}.${randomUUID()}.tmp`;
    try {
      for (const file of files) {
        await gunzipTo(
          file.path,
          join(staging, file.relativePath.slice(0, -COMPRESSED.length)),
        );
      }
      await rename(staging, target);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }

  private async writeManifest(
    sessionId: string,
    manifest: ConversationManifest,
  ): Promise<void> {
    const path = join(this.folderOf(sessionId), MANIFEST);
    const temporary = `${path}.${String(process.pid)}.tmp`;
    await writeFile(temporary, JSON.stringify(manifest), { mode: FILE_MODE });
    await rename(temporary, path);
  }

  private async manifestOf(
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

  private async sweep(folder: string, copy: string): Promise<void> {
    for (const name of await readdir(folder)) {
      if (name !== MANIFEST && name !== copy) {
        await rm(join(folder, name), { recursive: true, force: true });
      }
    }
  }

  private async evict(sessionId: string): Promise<void> {
    if ((await this.keptBytes()) <= this.limits.storeBytes) {
      return;
    }
    const kept = await this.keptCopies(await readdir(this.options.root));
    let bytes = kept.reduce((total, one) => total + one.manifest.bytes, 0);
    const oldestFirst = kept
      .filter(
        (one) =>
          one.sessionId !== sessionId && !this.puttingBack.has(one.sessionId),
      )
      .toSorted((one, other) =>
        one.manifest.copiedAt.localeCompare(other.manifest.copiedAt),
      );
    for (const one of oldestFirst) {
      if (bytes <= this.limits.storeBytes) {
        return;
      }
      await rm(this.folderOf(one.sessionId), { recursive: true, force: true });
      bytes -= one.manifest.bytes;
    }
  }

  private async keptBytes(): Promise<number> {
    const names = new Set(await readdir(this.options.root));
    for (const known of this.bytesOf.keys()) {
      if (!names.has(known)) {
        this.bytesOf.delete(known);
      }
    }
    await this.keptCopies([...names].filter((name) => !this.bytesOf.has(name)));
    return [...this.bytesOf.values()].reduce(
      (total, bytes) => total + bytes,
      0,
    );
  }

  private async keptCopies(sessionIds: readonly string[]): Promise<KeptCopy[]> {
    const read = await inBatches(sessionIds, {
      size: FILE_READS_AT_ONCE,
      map: async (sessionId) => {
        const manifest = await this.manifestOf(sessionId);
        if (manifest === null) {
          this.bytesOf.delete(sessionId);
          return [];
        }
        this.bytesOf.set(sessionId, manifest.bytes);
        return [{ sessionId, manifest }];
      },
    });
    return read.flat();
  }

  private folderOf(sessionId: string): string {
    return join(this.options.root, sessionId);
  }
}
