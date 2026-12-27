import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import { CONVERSATION_CHUNK_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";

const DAY_MS = 24 * 60 * 60 * 1000;

const unzip = promisify(gunzip);

export interface DownloadLimits {
  storeBytes: number;
  unusedMs: number;
}

export const DOWNLOAD_LIMITS: DownloadLimits = {
  storeBytes: 1024 * 1024 * 1024,
  unusedMs: 30 * DAY_MS,
};

export interface DownloadUse {
  sessionId: string;
  bytes: number;
  usedAt: number;
}

export async function unpacked({
  gzip,
  hash,
}: {
  gzip: Uint8Array;
  hash: string;
}): Promise<Uint8Array | null> {
  try {
    const raw = await unzip(gzip, {
      maxOutputLength: CONVERSATION_CHUNK_LARGEST_BYTES,
    });
    return createHash("sha256").update(raw).digest("hex") === hash ? raw : null;
  } catch {
    return null;
  }
}

export function toPrune(
  uses: readonly DownloadUse[],
  {
    at,
    busy,
    limits,
  }: { at: Date; busy: ReadonlySet<string>; limits: DownloadLimits },
): string[] {
  let bytes = uses.reduce((total, use) => total + use.bytes, 0);
  return uses
    .filter(({ sessionId }) => !busy.has(sessionId))
    .toSorted((one, other) => one.usedAt - other.usedAt)
    .filter((use) => {
      const goes =
        bytes > limits.storeBytes ||
        at.getTime() - use.usedAt > limits.unusedMs;
      bytes -= goes ? use.bytes : 0;
      return goes;
    })
    .map(({ sessionId }) => sessionId);
}
