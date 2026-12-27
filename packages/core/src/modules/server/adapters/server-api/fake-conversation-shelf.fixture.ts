import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import { refused } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import { memberIdOf } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  ConversationChunkContent,
  ConversationChunkUpload,
  PutConversationChunkRefusal,
  ReadConversationChunkRefusal,
  ServerAnswer,
  ServerConversationCopy,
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
  gzip: Uint8Array;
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
  prunedChunks: number;
  updatedAt: Date;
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
      prunedChunks: 0,
      updatedAt: new Date(),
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
      gzip: chunk.gzip,
    });
    copy.updatedAt = new Date();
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

  public ownOf(
    member: Granted,
    sessionIds: readonly string[],
  ): ServerConversationCopy[] {
    return [...this.copies.entries()]
      .filter(
        ([, copy]) =>
          this.isOf(member, copy) && sessionIds.includes(copy.sessionId),
      )
      .toSorted(([one], [other]) => (one < other ? 1 : -1))
      .map(([id, copy]) => ({
        id,
        conversationId: copy.conversationId,
        sessionId: copy.sessionId,
        chunks: copy.chunks.length,
        bytes: copy.rawBytes,
        complete: copy.prunedChunks === 0,
        updatedAt: copy.updatedAt.toISOString(),
      }));
  }

  public read(
    member: Granted,
    { copyId, seq }: { copyId: string; seq: number },
  ): ServerAnswer<ConversationChunkContent, ReadConversationChunkRefusal> {
    const copy = this.copies.get(copyId) ?? null;
    const chunk = copy?.chunks[seq] ?? null;
    if (copy === null || chunk === null || !this.isOf(member, copy)) {
      return refused("copy-gone");
    }
    return seq < copy.prunedChunks
      ? refused("chunk-gone")
      : { ok: true, value: { hash: chunk.hash, gzip: chunk.gzip } };
  }

  public prune(copyId: string, chunks: number): void {
    const copy = this.copies.get(copyId);
    if (copy !== undefined) {
      copy.prunedChunks = chunks;
    }
  }

  private isOf({ script, account }: Granted, copy: ShelvedCopy): boolean {
    return (
      copy.orgId === script.organisationId &&
      copy.owner === memberIdOf(account.email)
    );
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
