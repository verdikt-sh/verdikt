import { randomUUID } from "node:crypto";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { lastFileLines } from "@repo/core/libs/fs/file-lines";
import { putBrought } from "@repo/core/modules/session/adapters/conversation-store/brought-conversation.client";
import {
  carryConversation,
  exists,
  gunzippedEnd,
  gunzipTo,
  regularFile,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-files.client";
import {
  gunzipped,
  gzipHashedTo,
  legacyBeside,
  linkOrCopy,
  missingNeeded,
  putKeptSideBack,
  SideKeeping,
  sidePathsIn,
  storedSide,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-sides.client";
import {
  CONVERSATION_STORE_LIMITS,
  type ConversationStoreLimits,
  isUnchanged,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  BroughtConversation,
  ConversationCopy,
  ConversationDestination,
  ConversationEnd,
  ConversationEndRead,
  ConversationLeavingPort,
  ConversationPlace,
  ConversationStorePort,
  KeepOptions,
  KeptConversation,
  KeptRead,
  KeptWhole,
  LocatedConversation,
  PutBackConversation,
  StoredConversationCopy,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { CONVERSATION_MANIFEST_VERSION } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.schema";
import {
  continuesKept,
  KeptCopies,
} from "@repo/core/modules/session/adapters/conversation-store/kept-copies.client";
import { LeavingConversationsClient } from "@repo/core/modules/session/adapters/conversation-store/leaving-conversations.client";
import {
  isCompacted,
  searchedValuesIn,
} from "@repo/core/modules/session/adapters/conversation-store/sqlite-snapshot.client";

const CONVERSATION_COPY = "conversation.jsonl.gz";

export interface FileConversationStoreOptions {
  root: string;
  limits?: ConversationStoreLimits;
}

export class FileConversationStoreAdapter implements ConversationStorePort {
  private readonly limits: ConversationStoreLimits;
  private keeping: Promise<unknown> = Promise.resolve();
  private readonly inUse = new Map<string, number>();
  private readonly kept: KeptCopies;
  public readonly leaving: ConversationLeavingPort;

  public constructor(options: FileConversationStoreOptions) {
    this.limits = options.limits ?? CONVERSATION_STORE_LIMITS;
    this.kept = new KeptCopies(options.root);
    this.leaving = new LeavingConversationsClient({
      root: `${options.root}-leaving`,
      kept: this.kept,
      isInUse: (sessionId) => this.inUse.has(sessionId),
      inTurn: (work) => this.inTurn(work),
    });
  }

  public keep(
    sessionId: string,
    copy: ConversationCopy & KeepOptions,
  ): Promise<KeptConversation> {
    return this.inTurn(() => this.keepNow(sessionId, copy));
  }

  public async copies(): Promise<StoredConversationCopy[]> {
    const kept = await this.kept.all();
    return kept.map(({ sessionId, manifest }) => ({
      sessionId,
      bytes: manifest.bytes,
      copiedAt: new Date(manifest.copiedAt),
    }));
  }

  public drop(sessionIds: readonly string[]): Promise<string[]> {
    return this.inTurn(() => this.dropNow(sessionIds));
  }

  public async putBack(
    sessionId: string,
    place: LocatedConversation,
  ): Promise<PutBackConversation> {
    return this.hold(sessionId, () => this.putBackNow(sessionId, place));
  }

  public async hold<Result>(
    sessionId: string,
    work: () => Promise<Result>,
  ): Promise<Result> {
    this.inUse.set(sessionId, (this.inUse.get(sessionId) ?? 0) + 1);
    try {
      return await work();
    } finally {
      const left = (this.inUse.get(sessionId) ?? 1) - 1;
      if (left === 0) {
        this.inUse.delete(sessionId);
        this.keeping = this.keeping
          .then(() => this.sweep(sessionId))
          .catch(() => null);
      } else {
        this.inUse.set(sessionId, left);
      }
    }
  }

  public async unpack(
    sessionId: string,
    to: ConversationPlace,
  ): Promise<boolean> {
    const copy = await this.copyOf(sessionId, to);
    if (copy === null) {
      return false;
    }
    await rm(to.file, { force: true });
    await gunzipTo(copy, to.file);
    return true;
  }

  public carry(
    from: ConversationPlace,
    to: ConversationDestination,
  ): Promise<void> {
    return carryConversation(from, to);
  }

  public putBackFrom(
    brought: BroughtConversation,
    place: LocatedConversation,
  ): Promise<"put-back" | "incomplete"> {
    return putBrought(brought, place);
  }

  public async isWhole(
    sessionId: string,
    place: LocatedConversation,
  ): Promise<boolean> {
    if ((await regularFile(place.file)) !== null) {
      return true;
    }
    const kept = await this.keptCopyOf(sessionId, place);
    return kept !== null && !(await missingNeeded(place.beside, kept.sides));
  }

  public async keptWhole(
    sessionId: string,
    conversationId: string,
  ): Promise<KeptWhole | null> {
    const manifest = await this.kept.manifestOf(sessionId);
    if (
      manifest?.conversationId !== conversationId ||
      manifest.beside === null
    ) {
      return null;
    }
    const { conversation, files, leftBehind } = manifest.beside;
    return {
      copy: manifest.copy,
      bytes: conversation.bytes,
      source: manifest.source,
      files: files.map(({ path, bytes: size, hash, isDatabase, source }) => ({
        path,
        bytes: size,
        hash,
        isDatabase,
        source,
      })),
      leftBehind,
    };
  }

  public readKept(
    sessionId: string,
    read: KeptRead,
  ): AsyncIterable<Uint8Array> {
    return gunzipped(this.storedAt(sessionId, read));
  }

  public async *valuesOf(
    sessionId: string,
    read: KeptRead,
  ): AsyncIterable<Uint8Array | null> {
    const folder = await mkdtemp(join(tmpdir(), "verdikt-values-"));
    const file = join(folder, "values.sqlite");
    try {
      await gunzipTo(this.storedAt(sessionId, read), file);
      if (!isCompacted((await regularFile(file))?.size ?? 0)) {
        yield null;
        return;
      }
      yield* searchedValuesIn(file);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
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

  private inTurn<Result>(work: () => Promise<Result>): Promise<Result> {
    const done = this.keeping.then(work);
    this.keeping = done.catch(() => null);
    return done;
  }

  private async copyOf(
    sessionId: string,
    { conversationId }: ConversationPlace,
  ): Promise<string | null> {
    const manifest = await this.kept.manifestOf(sessionId);
    if (manifest?.conversationId !== conversationId) {
      return null;
    }
    const copy = join(
      this.kept.folderOf(sessionId),
      manifest.copy,
      CONVERSATION_COPY,
    );
    return (await regularFile(copy)) === null ? null : copy;
  }

  private storedAt(sessionId: string, { copy, path }: KeptRead): string {
    const folder = join(this.kept.folderOf(sessionId), copy);
    return path === null
      ? join(folder, CONVERSATION_COPY)
      : storedSide(folder, path);
  }

  private async keptCopyOf(
    sessionId: string,
    { conversationId }: ConversationPlace,
  ): Promise<{ folder: string; sides: ReadonlySet<string> } | null> {
    const manifest = await this.kept.manifestOf(sessionId);
    if (manifest?.conversationId !== conversationId) {
      return null;
    }
    const folder = join(this.kept.folderOf(sessionId), manifest.copy);
    const sides = await sidePathsIn(folder, manifest.beside);
    return { folder, sides: new Set(sides) };
  }

  private async putBackNow(
    sessionId: string,
    place: LocatedConversation,
  ): Promise<PutBackConversation> {
    const kept = await this.keptCopyOf(sessionId, place);
    const isPresent = await exists(place.file);
    if (kept === null) {
      return isPresent ? "present" : "no-copy";
    }
    if (!isPresent && (await missingNeeded(place.beside, kept.sides))) {
      return "no-copy";
    }
    for (const path of kept.sides) {
      await putKeptSideBack({ copy: kept.folder, path }, place.beside);
    }
    if (isPresent) {
      return "present";
    }
    await gunzipTo(join(kept.folder, CONVERSATION_COPY), place.file);
    return "put-back";
  }

  private async keepNow(
    sessionId: string,
    { place, at, onlyAdds = false }: ConversationCopy & KeepOptions,
  ): Promise<KeptConversation> {
    const source = await regularFile(place.file);
    if (source === null) {
      await this.learn(sessionId, place);
      return "absent";
    }
    if (source.size > this.limits.conversationBytes) {
      return "too-large";
    }
    const manifest = await this.kept.manifestOf(sessionId);
    const previous =
      manifest?.conversationId === place.conversationId ? manifest : null;
    const isSameConversation = isUnchanged(
      previous === null ? null : { ...previous, ...previous.source },
      { ...place, ...source },
    );
    const folder = this.kept.folderOf(sessionId);
    if (
      onlyAdds &&
      previous !== null &&
      !isSameConversation &&
      !(await continuesKept(
        place.file,
        join(folder, previous.copy, CONVERSATION_COPY),
      ))
    ) {
      return "replaced";
    }
    const copy = randomUUID();
    const target = join(folder, copy);
    const before =
      previous === null
        ? null
        : {
            folder: join(folder, previous.copy),
            beside: previous.beside,
          };
    try {
      const keeping = new SideKeeping({
        places: place.beside,
        target,
        limits: this.limits,
        previous: before,
      });
      if ((await keeping.look()) === "unchanged" && isSameConversation) {
        await rm(target, { recursive: true, force: true });
        return "unchanged";
      }
      const sides = await keeping.write();
      const conversation = await this.conversationKept(place.file, {
        to: join(target, CONVERSATION_COPY),
        same: isSameConversation ? before : null,
      });
      const bytes = sides.files.reduce(
        (total, { stored }) => total + stored,
        conversation.stored,
      );
      await this.kept.switchTo(sessionId, {
        version: CONVERSATION_MANIFEST_VERSION,
        conversationId: place.conversationId,
        file: place.file,
        copy,
        copiedAt: at.toISOString(),
        source: { size: source.size, mtimeMs: source.mtimeMs },
        bytes,
        beside: { ...sides, conversation: { bytes: conversation.bytes } },
      });
    } catch (error) {
      await rm(target, { recursive: true, force: true });
      throw error;
    }
    await this.sweep(sessionId);
    return "kept";
  }

  private async conversationKept(
    file: string,
    {
      to,
      same,
    }: {
      to: string;
      same: {
        folder: string;
        beside: { conversation: { bytes: number } } | null;
      } | null;
    },
  ): Promise<{ bytes: number; stored: number }> {
    if (same?.beside == null) {
      return gzipHashedTo(file, to);
    }
    await linkOrCopy(join(same.folder, CONVERSATION_COPY), to);
    return {
      bytes: same.beside.conversation.bytes,
      stored: (await regularFile(to))?.size ?? 0,
    };
  }

  private async sweep(sessionId: string): Promise<void> {
    if (!this.inUse.has(sessionId)) {
      await this.kept.sweep(sessionId);
    }
  }

  private async learn(
    sessionId: string,
    place: ConversationPlace,
  ): Promise<void> {
    const manifest = await this.kept.manifestOf(sessionId);
    if (
      manifest?.conversationId !== place.conversationId ||
      manifest.beside !== null
    ) {
      return;
    }
    const copy = join(this.kept.folderOf(sessionId), manifest.copy);
    await this.kept.switchTo(sessionId, {
      ...manifest,
      beside: await legacyBeside(manifest, {
        copy,
        conversation: join(copy, CONVERSATION_COPY),
      }),
    });
  }

  private async dropNow(sessionIds: readonly string[]): Promise<string[]> {
    const held = new Set(await this.kept.names());
    const dropped: string[] = [];
    for (const sessionId of sessionIds) {
      if (held.has(sessionId) && !this.inUse.has(sessionId)) {
        await this.kept.remove(sessionId);
        dropped.push(sessionId);
      }
    }
    return dropped;
  }
}
