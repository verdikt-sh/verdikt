import { open } from "node:fs/promises";

import { isMissing } from "@repo/core/libs/fs/fs-errors";

export interface FileLine {
  text: string;
  end: number;
}

export interface LinesFrom {
  offset: number;
  maxLines: number;
}

export interface LastLines {
  maxBytes: number;
}

const LINE_BREAK = 0x0a;
const CHUNK_BYTES = 64 * 1024;

export function bufferLinesFrom(
  bytes: Buffer,
  { offset, maxLines }: LinesFrom,
): FileLine[] {
  const lines: FileLine[] = [];
  let start = offset;
  let breakAt = bytes.indexOf(LINE_BREAK, start);
  while (breakAt !== -1 && lines.length < maxLines) {
    lines.push({
      text: bytes.subarray(start, breakAt).toString("utf8"),
      end: breakAt + 1,
    });
    start = breakAt + 1;
    breakAt = bytes.indexOf(LINE_BREAK, start);
  }
  return lines;
}

async function opened(path: string) {
  try {
    return await open(path, "r");
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

export async function fileLinesFrom(
  path: string,
  { offset, maxLines }: LinesFrom,
): Promise<FileLine[]> {
  const handle = await opened(path);
  if (handle === null) {
    return [];
  }
  try {
    const lines: FileLine[] = [];
    let start = offset;
    let pending = Buffer.alloc(0);
    while (lines.length < maxLines) {
      const chunk = Buffer.alloc(CHUNK_BYTES);
      const { bytesRead } = await handle.read(
        chunk,
        0,
        CHUNK_BYTES,
        start + pending.length,
      );
      if (bytesRead === 0) {
        return lines;
      }
      pending = Buffer.concat([pending, chunk.subarray(0, bytesRead)]);
      const found = bufferLinesFrom(pending, {
        offset: 0,
        maxLines: maxLines - lines.length,
      });
      for (const line of found) {
        lines.push({ text: line.text, end: start + line.end });
      }
      const used = found.at(-1)?.end ?? 0;
      start += used;
      pending = pending.subarray(used);
    }
    return lines;
  } finally {
    await handle.close();
  }
}

export async function wholeLinesEnd(path: string): Promise<number> {
  const handle = await open(path, "r");
  try {
    const { size } = await handle.stat();
    const chunk = Buffer.alloc(CHUNK_BYTES);
    for (let end = size; end > 0; end -= CHUNK_BYTES) {
      const from = Math.max(0, end - CHUNK_BYTES);
      const { bytesRead } = await handle.read(chunk, 0, end - from, from);
      const breakAt = chunk.subarray(0, bytesRead).lastIndexOf(LINE_BREAK);
      if (breakAt !== -1) {
        return from + breakAt + 1;
      }
    }
    return 0;
  } finally {
    await handle.close();
  }
}

export function lastBufferLines(
  bytes: Buffer,
  { maxBytes }: LastLines,
): string[] {
  const from = Math.max(0, bytes.length - maxBytes);
  const offset = from === 0 ? 0 : bytes.indexOf(LINE_BREAK, from - 1) + 1;
  return from > 0 && offset === 0
    ? []
    : bufferLinesFrom(bytes, { offset, maxLines: Infinity }).map(
        ({ text }) => text,
      );
}

export async function lastFileLines(
  path: string,
  { maxBytes }: LastLines,
): Promise<string[]> {
  const handle = await opened(path);
  if (handle === null) {
    return [];
  }
  try {
    const { size } = await handle.stat();
    const from = Math.max(0, size - maxBytes - 1);
    const bytes = Buffer.alloc(size - from);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, from);
    return lastBufferLines(bytes.subarray(0, bytesRead), { maxBytes });
  } finally {
    await handle.close();
  }
}
