import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import { refused } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import { memberIdOf } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  ConversationChunkUpload,
  PutConversationChunkRefusal,
  ServerAnswer,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  CONVERSATION_CHUNK_LARGEST_BYTES,
  CONVERSATION_COPY_LARGEST_BYTES,
} from "@repo/server-contract/conversations.contract";

interface ShelvedConversationChunk {
  copyId: string;
  seq: number;
  start: number;
  hash: string;
  raw: Uint8Array;
}

interface ShelvedCopy {
  orgId: string | null;
  owner: string;
  conversationId: string;
  sessionId: string;
  taskId: string;
  chunks: ShelvedConversationChunk[];
  rawBytes: number;
  storedBytes: number;
}

const STORED = { ok: true, value: null } as const;

const unzip = promisify(gunzip);

async function unzipped(
  gzip: Uint8Array,
): Promise<Uint8Array | "too-large" | null> {
  try {
    return new Uint8Array(
      await unzip(gzip, { maxOutputLength: CONVERSATION_CHUNK_LARGEST_BYTES }),
    );
  } catch (error) {
    return error instanceof RangeError ? "too-large" : null;
  }
}

export class FakeConversationShelf {
  private readonly copies = new Map<string, ShelvedCopy>();

  public async put(
    { script, account }: Granted,
    chunk: ConversationChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>> {
    const orgId = script.organisationId;
    const owner = memberIdOf(account.email);
    const storeLimit = script.conversationsMaxBytes;
    const raw = await unzipped(chunk.gzip);
    if (raw === "too-large") {
      return refused("too-large");
    }
    if (
      raw === null ||
      createHash("sha256").update(raw).digest("hex") !== chunk.hash
    ) {
      return refused("hash-mismatch");
    }
    const copy = this.copies.get(chunk.copyId) ?? {
      orgId,
      owner,
      conversationId: chunk.conversationId,
      sessionId: chunk.sessionId,
      taskId: chunk.taskId,
      chunks: [],
      rawBytes: 0,
      storedBytes: 0,
    };
    if (
      copy.orgId !== orgId ||
      copy.owner !== owner ||
      copy.conversationId !== chunk.conversationId ||
      copy.sessionId !== chunk.sessionId ||
      copy.taskId !== chunk.taskId
    ) {
      return refused("conflict");
    }
    const held = copy.chunks[chunk.seq] ?? null;
    if (held !== null) {
      return held.start === chunk.start && held.hash === chunk.hash
        ? STORED
        : refused("conflict");
    }
    if (chunk.seq !== copy.chunks.length || chunk.start !== copy.rawBytes) {
      return refused("conflict");
    }
    if (copy.rawBytes + raw.length > CONVERSATION_COPY_LARGEST_BYTES) {
      return refused("too-large");
    }
    if (
      storeLimit !== null &&
      this.storedOf(orgId) + chunk.gzip.length > storeLimit
    ) {
      return refused("store-full");
    }
    copy.chunks.push({
      copyId: chunk.copyId,
      seq: chunk.seq,
      start: chunk.start,
      hash: chunk.hash,
      raw,
    });
    copy.rawBytes += raw.length;
    copy.storedBytes += chunk.gzip.length;
    this.copies.set(chunk.copyId, copy);
    return STORED;
  }

  public deleteOf({ script, account }: Granted, taskId: string): void {
    const owner = memberIdOf(account.email);
    for (const [copyId, copy] of this.copies) {
      if (
        copy.orgId === script.organisationId &&
        copy.owner === owner &&
        copy.taskId === taskId
      ) {
        this.copies.delete(copyId);
      }
    }
  }

  public copiesOf(taskId: string): Uint8Array[] {
    return [...this.copies.values()]
      .filter((copy) => copy.taskId === taskId)
      .map(({ chunks }) => Buffer.concat(chunks.map(({ raw }) => raw)));
  }

  private storedOf(orgId: string | null): number {
    return [...this.copies.values()]
      .filter((copy) => copy.orgId === orgId)
      .reduce((total, copy) => total + copy.storedBytes, 0);
  }
}
