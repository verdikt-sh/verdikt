import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import { refused } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import { memberIdOf } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  ConversationChunkContent,
  ConversationChunkUpload,
  MovedCopies,
  PutConversationChunkRefusal,
  ReadConversationChunkRefusal,
  ServerAnswer,
  ServerConversationCopy,
  ServerSideFile,
  SideFileChunkUpload,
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
  side: ShelvedSide | null;
  isMoved: boolean;
}

interface ShelvedSide {
  of: string;
  path: string;
  wholeHash: string | null;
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

interface ShelvedChunkInput extends ConversationChunkUpload {
  side?: ShelvedSide | null;
}

function isSameSide(
  one: ShelvedSide | null,
  other: ShelvedSide | null,
): boolean {
  return one?.of === other?.of && one?.path === other?.path;
}

export class FakeConversationShelf {
  private readonly copies = new Map<string, ShelvedCopy>();

  public async putSide(
    member: Granted,
    { copyId, fileId, path, wholeHash, ...chunk }: SideFileChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>> {
    const main = this.copies.get(copyId) ?? null;
    if (main?.side !== null || !this.isOf(member, main)) {
      return refused("conflict");
    }
    const { conversationId, sessionId, taskId } = main;
    const put = await this.put(member, {
      ...chunk,
      copyId: fileId,
      conversationId,
      sessionId,
      taskId,
      side: { of: copyId, path, wholeHash: null },
    });
    const file = this.copies.get(fileId) ?? null;
    if (put.ok && wholeHash !== null && file?.side != null) {
      file.side.wholeHash = wholeHash;
      for (const [id, { side }] of this.copies) {
        if (side?.of === copyId && side.path === path && id !== fileId) {
          this.copies.delete(id);
        }
      }
    }
    return put;
  }

  public sidesOf(member: Granted, copyId: string): ServerSideFile[] | null {
    const main = this.copies.get(copyId) ?? null;
    if (main?.side !== null || !this.isOf(member, main)) {
      return null;
    }
    return [...this.copies]
      .flatMap(([id, { side, chunks, rawBytes, prunedChunks }]) =>
        side?.of !== copyId || side.wholeHash === null
          ? []
          : [
              {
                id,
                path: side.path,
                chunks: chunks.length,
                bytes: rawBytes,
                hash: side.wholeHash,
                complete: prunedChunks === 0,
              },
            ],
      )
      .toSorted((one, other) => (one.id < other.id ? -1 : 1));
  }

  public async put(
    member: Granted,
    { side = null, ...chunk }: ShelvedChunkInput,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>> {
    const { script, account } = member;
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
      side,
      isMoved: false,
    };
    if (
      !this.isOf(member, copy) ||
      copy.conversationId !== chunk.conversationId ||
      copy.sessionId !== chunk.sessionId ||
      copy.taskId !== chunk.taskId ||
      !isSameSide(copy.side, side)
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
        copy.taskId === taskId &&
        !this.isOnlyCopy(copy)
      ) {
        this.copies.delete(copyId);
      }
    }
  }

  private isOnlyCopy({ isMoved, side }: ShelvedCopy): boolean {
    return (
      isMoved || (side !== null && this.copies.get(side.of)?.isMoved === true)
    );
  }

  public ownOf(
    member: Granted,
    sessionIds: readonly string[],
  ): ServerConversationCopy[] {
    return [...this.copies.entries()]
      .filter(
        ([, copy]) =>
          copy.side === null &&
          this.isOf(member, copy) &&
          sessionIds.includes(copy.sessionId),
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

  public markMoved(
    member: Granted,
    { copyIds, isMoved }: MovedCopies,
  ): string[] {
    return copyIds.filter((copyId) => {
      const copy = this.copies.get(copyId) ?? null;
      if (copy?.side !== null || !this.isOf(member, copy)) {
        return false;
      }
      copy.isMoved = isMoved;
      return true;
    });
  }

  public movedIds(): string[] {
    return [...this.copies].flatMap(([id, { isMoved }]) =>
      isMoved ? [id] : [],
    );
  }

  private isOf({ script, account }: Granted, copy: ShelvedCopy): boolean {
    return (
      copy.orgId === script.organisationId &&
      copy.owner === memberIdOf(account.email)
    );
  }

  public heldRaw(): Uint8Array[] {
    return [...this.copies.values()].map(({ chunks }) =>
      Buffer.concat(chunks.map(({ raw }) => raw)),
    );
  }

  public copiesOf(taskId: string): Uint8Array[] {
    return [...this.copies.values()]
      .filter((copy) => copy.side === null && copy.taskId === taskId)
      .map(({ chunks }) => Buffer.concat(chunks.map(({ raw }) => raw)));
  }

  private storedOf(orgId: string | null): number {
    return [...this.copies.values()]
      .filter((copy) => copy.orgId === orgId)
      .reduce((total, copy) => total + copy.storedBytes, 0);
  }
}
