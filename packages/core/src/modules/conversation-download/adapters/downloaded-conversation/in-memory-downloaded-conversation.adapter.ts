import { createHash } from "node:crypto";

import {
  DOWNLOAD_LIMITS,
  type DownloadLimits,
  toPrune,
  unpacked,
} from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.constants";
import type {
  Assembled,
  DownloadedChunk,
  DownloadedConversation,
  DownloadedConversationPort,
  DownloadOf,
  DownloadsPrune,
  WholeCopy,
  WholeSideFile,
} from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.port";

interface MemoryDownload {
  copyId: string | null;
  conversation: Uint8Array | null;
  chunks: Map<string, Map<number, DownloadedChunk>>;
  usedAt: number;
}

export class InMemoryDownloadedConversationAdapter implements DownloadedConversationPort {
  private readonly downloads = new Map<string, MemoryDownload>();
  private readonly beside = new Map<string, Uint8Array>();

  public constructor(
    private readonly limits: DownloadLimits = DOWNLOAD_LIMITS,
  ) {}

  public find(sessionId: string): Promise<DownloadedConversation | null> {
    const copyId = this.downloads.get(sessionId)?.copyId ?? null;
    return Promise.resolve(
      copyId === null
        ? null
        : {
            copyId,
            bytes: this.read(sessionId)?.length ?? 0,
            file: `/downloads/${sessionId}/${copyId}.jsonl`,
          },
    );
  }

  public read(sessionId: string): Uint8Array | null {
    return this.downloads.get(sessionId)?.conversation ?? null;
  }

  public sizes(): Promise<ReadonlyMap<string, number>> {
    return Promise.resolve(
      new Map(
        [...this.downloads].map(([sessionId, download]) => [
          sessionId,
          this.bytesOf(download),
        ]),
      ),
    );
  }

  public among(sessionIds: readonly string[]): Promise<ReadonlySet<string>> {
    return Promise.resolve(
      new Set(sessionIds.filter((sessionId) => this.read(sessionId) !== null)),
    );
  }

  public heldChunks(of: DownloadOf): Promise<ReadonlySet<number>> {
    return Promise.resolve(new Set(this.chunksOf(of).keys()));
  }

  public async addChunk(
    of: DownloadOf,
    chunk: DownloadedChunk,
  ): Promise<boolean> {
    if ((await unpacked(chunk)) === null) {
      return false;
    }
    const download = this.downloads.get(of.sessionId) ?? {
      copyId: null,
      conversation: null,
      chunks: new Map<string, Map<number, DownloadedChunk>>(),
      usedAt: Date.now(),
    };
    const chunks =
      download.chunks.get(of.copyId) ?? new Map<number, DownloadedChunk>();
    chunks.set(chunk.seq, chunk);
    download.chunks.set(of.copyId, chunks);
    this.downloads.set(of.sessionId, download);
    return true;
  }

  public async assemble(of: DownloadOf, whole: WholeCopy): Promise<Assembled> {
    const held = this.chunksOf(of);
    const parts: Uint8Array[] = [];
    for (let seq = 0; seq < whole.chunks; seq += 1) {
      const chunk = held.get(seq) ?? null;
      const raw = chunk === null ? null : await unpacked(chunk);
      if (raw === null) {
        held.delete(seq);
        return "chunk-missing";
      }
      parts.push(raw);
    }
    const conversation = new Uint8Array(Buffer.concat(parts));
    const download = this.downloads.get(of.sessionId) ?? null;
    if (download === null || conversation.length !== whole.bytes) {
      await this.discardChunks(of);
      return "other-size";
    }
    this.downloads.set(of.sessionId, {
      ...download,
      copyId: of.copyId,
      conversation,
      chunks: new Map(),
    });
    return "assembled";
  }

  public async addBeside(
    { sessionId, copyId }: DownloadOf,
    { hash, bytes, chunks }: WholeSideFile,
  ): Promise<string | null> {
    const parts: Uint8Array[] = [];
    for await (const chunk of chunks) {
      const raw = await unpacked(chunk);
      if (raw === null) {
        return null;
      }
      parts.push(raw);
    }
    const whole = Buffer.concat(parts);
    if (
      whole.length !== bytes ||
      createHash("sha256").update(whole).digest("hex") !== hash
    ) {
      return null;
    }
    const file = `/downloads/${sessionId}/${copyId}.beside/${hash}`;
    this.beside.set(file, whole);
    return file;
  }

  public readBeside(file: string): Uint8Array | null {
    return this.beside.get(file) ?? null;
  }

  public discardChunks({ sessionId, copyId }: DownloadOf): Promise<void> {
    this.downloads.get(sessionId)?.chunks.delete(copyId);
    return Promise.resolve();
  }

  public remove(sessionId: string): Promise<void> {
    this.downloads.delete(sessionId);
    for (const file of this.beside.keys()) {
      if (file.startsWith(`/downloads/${sessionId}/`)) {
        this.beside.delete(file);
      }
    }
    return Promise.resolve();
  }

  public used(sessionId: string, at: Date): Promise<void> {
    const download = this.downloads.get(sessionId) ?? null;
    if (download !== null) {
      download.usedAt = at.getTime();
    }
    return Promise.resolve();
  }

  public prune({ at, busy }: DownloadsPrune): Promise<void> {
    const uses = [...this.downloads.entries()].map(([sessionId, download]) => ({
      sessionId,
      usedAt: download.usedAt,
      bytes: this.bytesOf(download),
    }));
    for (const sessionId of toPrune(uses, { at, busy, limits: this.limits })) {
      this.downloads.delete(sessionId);
    }
    return Promise.resolve();
  }

  private bytesOf({ conversation, chunks }: MemoryDownload): number {
    return [...chunks.values()]
      .flatMap((held) => [...held.values()])
      .reduce(
        (total, { gzip }) => total + gzip.length,
        conversation?.length ?? 0,
      );
  }

  private chunksOf({
    sessionId,
    copyId,
  }: DownloadOf): Map<number, DownloadedChunk> {
    return (
      this.downloads.get(sessionId)?.chunks.get(copyId) ??
      new Map<number, DownloadedChunk>()
    );
  }
}
