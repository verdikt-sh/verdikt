import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  copyFile,
  cp,
  type FileHandle,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";

import {
  asideSuffix,
  besideOf,
  CONVERSATION_STORE_LIMITS,
  type ConversationStoreLimits,
  isUnchanged,
  TOOL_RESULTS_FOLDER,
  toolResultsFit,
  toolResultsOf,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  ConversationCopy,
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
const COMPARED_BYTES = 65_536;
const FILE_MODE = 0o600;
const FOLDER_MODE = 0o700;

export interface FileConversationStoreOptions {
  root: string;
  limits?: ConversationStoreLimits;
}

interface SourceFile {
  path: string;
  relativePath: string;
  size: number;
}

interface Source {
  size: number;
  mtimeMs: number;
}

interface KeptCopy {
  sessionId: string;
  manifest: ConversationManifest;
}

async function regularFile(path: string): Promise<Source | null> {
  try {
    const found = await lstat(path);
    return found.isFile() ? { size: found.size, mtimeMs: found.mtimeMs } : null;
  } catch {
    return null;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

async function pieceOf(
  file: FileHandle,
  { at, size }: { at: number; size: number },
): Promise<Buffer> {
  const { buffer, bytesRead } = await file.read(
    Buffer.alloc(size),
    0,
    size,
    at,
  );
  return buffer.subarray(0, bytesRead);
}

async function startsAlike(
  { from, to }: { from: string; to: string },
  length: number,
): Promise<boolean> {
  await using one = await open(from);
  await using other = await open(to);
  for (let at = 0; at < length; at += COMPARED_BYTES) {
    const size = Math.min(COMPARED_BYTES, length - at);
    const mine = await pieceOf(one, { at, size });
    if (!mine.equals(await pieceOf(other, { at, size }))) {
      return false;
    }
  }
  return true;
}

async function setAside(place: ConversationPlace): Promise<void> {
  const suffix = asideSuffix();
  const beside = besideOf(place);
  await rename(place.file, `${place.file}${suffix}`);
  if (await exists(beside)) {
    await rename(beside, `${beside}${suffix}`);
  }
}

async function filesUnder(root: string): Promise<SourceFile[]> {
  let entries;
  try {
    entries = await readdir(root, { recursive: true, withFileTypes: true });
  } catch {
    return [];
  }
  const files: SourceFile[] = [];
  for (const entry of entries.filter((one) => one.isFile())) {
    const path = join(entry.parentPath, entry.name);
    const found = await regularFile(path);
    if (found !== null) {
      files.push({
        path,
        relativePath: relative(root, path),
        size: found.size,
      });
    }
  }
  return files;
}

async function gzipTo(from: string, to: string): Promise<number> {
  await mkdir(dirname(to), { recursive: true });
  await pipeline(
    createReadStream(from),
    createGzip(),
    createWriteStream(to, { mode: FILE_MODE }),
  );
  return (await stat(to)).size;
}

async function gunzipTo(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  const temporary = `${to}.${randomUUID()}.tmp`;
  try {
    await pipeline(
      createReadStream(from),
      createGunzip(),
      createWriteStream(temporary, { mode: FILE_MODE, flags: "wx" }),
    );
    const now = new Date();
    await utimes(temporary, now, now);
    await link(temporary, to);
  } finally {
    await rm(temporary, { force: true });
  }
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

  public async carry(
    from: ConversationPlace,
    to: ConversationPlace,
  ): Promise<void> {
    const [source, target] = await Promise.all([
      regularFile(from.file),
      regularFile(to.file),
    ]);
    if (source === null) {
      return;
    }
    if (target !== null) {
      const shared = Math.min(source.size, target.size);
      if (await startsAlike({ from: from.file, to: to.file }, shared)) {
        if (target.size >= source.size) {
          return;
        }
      } else if (target.mtimeMs >= source.mtimeMs) {
        return;
      } else {
        await setAside(to);
      }
    }
    await mkdir(dirname(to.file), { recursive: true, mode: FOLDER_MODE });
    if (await exists(besideOf(from))) {
      await cp(besideOf(from), besideOf(to), {
        recursive: true,
        force: true,
        verbatimSymlinks: true,
      });
    }
    const temporary = `${to.file}.${randomUUID()}.tmp`;
    try {
      await copyFile(from.file, temporary);
      await rename(temporary, to.file);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  public async realPath(path: string): Promise<string | null> {
    try {
      return await realpath(path);
    } catch {
      return null;
    }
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
    const kept = await this.keptCopies();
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

  private async keptCopies(): Promise<KeptCopy[]> {
    const kept: KeptCopy[] = [];
    for (const sessionId of await readdir(this.options.root)) {
      const manifest = await this.manifestOf(sessionId);
      if (manifest !== null) {
        kept.push({ sessionId, manifest });
      }
    }
    return kept;
  }

  private folderOf(sessionId: string): string {
    return join(this.options.root, sessionId);
  }
}
