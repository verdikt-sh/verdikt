import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import { Injectable } from "@nestjs/common";
import {
  CONVERSATION_CHUNK_LARGEST_BYTES,
  CONVERSATION_COPY_LARGEST_BYTES,
  CONVERSATION_SIDE_FILES_LARGEST_BYTES,
  CONVERSATION_SIDE_FILES_MAX,
} from "@repo/server-contract/conversations.contract";

const unzip = promisify(gunzip);

export interface SideOf {
  copyId: string;
  path: string;
}

export interface OtherSideFiles {
  files: number;
  rawBytes: number;
}

interface CopyNames {
  organizationId: string;
  owner: string;
  taskId: string;
  sessionId: string;
  conversationId: string;
  side: SideOf | null;
}

export interface CopyHead extends CopyNames {
  chunks: number;
  prunedChunks: number;
  rawBytes: number;
  isBeingDeleted: boolean;
}

export interface ChunkClaim extends CopyNames {
  seq: number;
  start: number;
  rawSize: number;
  hash: string;
}

export interface HeldChunk {
  start: number;
  hash: string;
}

export interface SentChunk {
  gzipped: Uint8Array;
  hash: string;
}

export type ChunkRead = { rawSize: number } | "too-large" | "hash-mismatch";

export type ChunkVerdict =
  | "create"
  | "append"
  | "already"
  | "conflict"
  | "too-large";

export interface ChunkJudged {
  head: CopyHead | null;
  claim: ChunkClaim;
  held: HeldChunk | null;
}

@Injectable()
export class ChunkDomainService {
  public async read({ gzipped, hash }: SentChunk): Promise<ChunkRead> {
    let raw: Uint8Array;
    try {
      raw = new Uint8Array(
        await unzip(gzipped, {
          maxOutputLength: CONVERSATION_CHUNK_LARGEST_BYTES,
        }),
      );
    } catch (error) {
      return this.isTooLarge(error) ? "too-large" : "hash-mismatch";
    }
    return createHash("sha256").update(raw).digest("hex") === hash
      ? { rawSize: raw.length }
      : "hash-mismatch";
  }

  public judge({ head, claim, held }: ChunkJudged): ChunkVerdict {
    if (head === null) {
      if (claim.seq !== 0 || claim.start !== 0) {
        return "conflict";
      }
      return this.fits(0, claim) ? "create" : "too-large";
    }
    if (head.isBeingDeleted || !this.sameNames(head, claim)) {
      return "conflict";
    }
    if (claim.seq < head.prunedChunks) {
      return "already";
    }
    if (claim.seq < head.chunks) {
      return held !== null &&
        held.start === claim.start &&
        held.hash === claim.hash
        ? "already"
        : "conflict";
    }
    if (claim.seq !== head.chunks || claim.start !== head.rawBytes) {
      return "conflict";
    }
    return this.fits(head.rawBytes, claim) ? "append" : "too-large";
  }

  public hasRoomFor(
    { files, rawBytes }: OtherSideFiles,
    fileBytes: number,
  ): boolean {
    return (
      files < CONVERSATION_SIDE_FILES_MAX &&
      rawBytes + fileBytes <= CONVERSATION_SIDE_FILES_LARGEST_BYTES
    );
  }

  private isTooLarge(error: unknown): boolean {
    return (
      error instanceof RangeError &&
      "code" in error &&
      error.code === "ERR_BUFFER_TOO_LARGE"
    );
  }

  private sameNames(head: CopyNames, claim: CopyNames): boolean {
    return (
      head.organizationId === claim.organizationId &&
      head.owner === claim.owner &&
      head.taskId === claim.taskId &&
      head.sessionId === claim.sessionId &&
      head.conversationId === claim.conversationId &&
      head.side?.copyId === claim.side?.copyId &&
      head.side?.path === claim.side?.path
    );
  }

  private fits(rawBytes: number, claim: ChunkClaim): boolean {
    return rawBytes + claim.rawSize <= CONVERSATION_COPY_LARGEST_BYTES;
  }
}
