import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import {
  copyFile,
  cp,
  type FileHandle,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  stat,
  utimes,
} from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";

import { lastBufferLines, wholeLinesEnd } from "@repo/core/libs/fs/file-lines";
import { isTaken } from "@repo/core/libs/fs/fs-errors";
import {
  asideSuffix,
  besideOf,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  CarriedFolder,
  ConversationDestination,
  ConversationEnd,
  ConversationPlace,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";

const COMPARED_BYTES = 65_536;
export const FILE_MODE = 0o600;
const FOLDER_MODE = 0o700;

export interface SourceFile {
  path: string;
  relativePath: string;
  size: number;
}

interface Source {
  size: number;
  mtimeMs: number;
}

export async function regularFile(path: string): Promise<Source | null> {
  try {
    const found = await lstat(path);
    return found.isFile() ? { size: found.size, mtimeMs: found.mtimeMs } : null;
  } catch {
    return null;
  }
}

export async function exists(path: string): Promise<boolean> {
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

async function carryFolder(
  { from, to }: CarriedFolder,
  aside: string | null,
): Promise<void> {
  if (!(await exists(from))) {
    return;
  }
  const temporary = `${to}.${randomUUID()}.tmp`;
  try {
    await mkdir(dirname(to), { recursive: true, mode: FOLDER_MODE });
    await cp(from, temporary, { recursive: true, verbatimSymlinks: true });
    if (aside === null) {
      await rm(to, { recursive: true, force: true });
    } else if (await exists(to)) {
      await mkdir(aside, { recursive: true, mode: FOLDER_MODE });
      await rename(to, join(aside, basename(to)));
    }
    await rename(temporary, to);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

async function setAside(place: ConversationPlace): Promise<string> {
  const suffix = asideSuffix();
  const beside = besideOf(place);
  await rename(place.file, `${place.file}${suffix}`);
  if (await exists(beside)) {
    await rename(beside, `${beside}${suffix}`);
  }
  return `${place.file}${suffix}.folders`;
}

export async function filesUnder(root: string): Promise<SourceFile[]> {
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

export async function gzipTo(from: string, to: string): Promise<number> {
  await mkdir(dirname(to), { recursive: true });
  await pipeline(
    createReadStream(from),
    createGzip(),
    createWriteStream(to, { mode: FILE_MODE }),
  );
  return (await stat(to)).size;
}

async function putNew(
  to: string,
  write: (file: WriteStream) => Promise<void>,
): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  const temporary = `${to}.${randomUUID()}.tmp`;
  try {
    await write(createWriteStream(temporary, { mode: FILE_MODE, flags: "wx" }));
    const now = new Date();
    await utimes(temporary, now, now);
    await link(temporary, to);
  } finally {
    await rm(temporary, { force: true });
  }
}

export function gunzipTo(from: string, to: string): Promise<void> {
  return putNew(to, (file) =>
    pipeline(createReadStream(from), createGunzip(), file),
  );
}

export async function gunzippedEnd(
  from: string,
  maxBytes: number,
): Promise<ConversationEnd> {
  const chunks: Buffer[] = [];
  let held = 0;
  let size = 0;
  await pipeline(
    createReadStream(from),
    createGunzip(),
    async (source: AsyncIterable<Buffer>) => {
      for await (const chunk of source) {
        chunks.push(chunk);
        held += chunk.length;
        size += chunk.length;
        let first = chunks[0];
        while (first !== undefined && held - first.length > maxBytes) {
          chunks.shift();
          held -= first.length;
          first = chunks[0];
        }
      }
    },
  );
  return {
    lines: lastBufferLines(Buffer.concat(chunks), { maxBytes }),
    whole: size <= maxBytes,
  };
}

export async function carryConversation(
  from: ConversationPlace,
  { folders, ...to }: ConversationDestination,
): Promise<void> {
  let aside: string | null = null;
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
      aside = await setAside(to);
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
  for (const folder of folders) {
    await carryFolder(folder, aside);
  }
  const temporary = `${to.file}.${randomUUID()}.tmp`;
  try {
    await copyFile(from.file, temporary);
    await rename(temporary, to.file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function copyWholeLines(from: string, to: string): Promise<void> {
  if (await exists(to)) {
    return;
  }
  const end = await wholeLinesEnd(from);
  if (end === 0) {
    throw new Error(`no whole line of a conversation in ${from}`);
  }
  await putNew(to, (file) =>
    pipeline(createReadStream(from, { end: end - 1 }), file),
  ).catch((error: unknown) => {
    if (!isTaken(error)) {
      throw error;
    }
  });
}
