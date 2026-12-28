import { basename, join } from "node:path";

import { lastBufferLines } from "@repo/core/libs/fs/file-lines";
import {
  asideSuffix,
  besideOf,
  CONVERSATION_STORE_LIMITS,
  type ConversationStoreLimits,
  isUnchanged,
  toolResultsFit,
  toolResultsOf,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  CarriedFolder,
  ConversationDestination,
  ConversationCopy,
  ConversationEnd,
  ConversationEndRead,
  ConversationPlace,
  ConversationStorePort,
  KeptConversation,
  PutBackConversation,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";

interface MemoryFile {
  content: string;
  mtimeMs: number;
  link: boolean;
}

interface MemoryCopy {
  conversationId: string;
  file: string;
  size: number;
  mtimeMs: number;
  conversation: string;
  toolResults: Map<string, string>;
  copiedAt: number;
  order: number;
  bytes: number;
}

function sizeOf(content: string): number {
  return Buffer.byteLength(content);
}

export class InMemoryConversationStoreAdapter implements ConversationStorePort {
  public readonly kept: string[] = [];
  public readonly putBacks: string[] = [];
  private readonly files = new Map<string, MemoryFile>();
  private readonly copies = new Map<string, MemoryCopy>();
  private lastModified = 0;
  private copiedCount = 0;

  public constructor(
    private readonly limits: ConversationStoreLimits = CONVERSATION_STORE_LIMITS,
  ) {}

  public write(path: string, content: string): void {
    this.files.set(path, { content, mtimeMs: this.now(), link: false });
  }

  public link(path: string): void {
    this.files.set(path, { content: "", mtimeMs: this.now(), link: true });
  }

  public remove(path: string): void {
    for (const key of this.files.keys()) {
      if (key === path || key.startsWith(`${path}/`)) {
        this.files.delete(key);
      }
    }
  }

  public read(path: string): string | null {
    return this.files.get(path)?.content ?? null;
  }

  public modifiedAt(path: string): number | null {
    return this.files.get(path)?.mtimeMs ?? null;
  }

  public namesIn(folder: string): string[] {
    const inside = [...this.files.keys()].filter((path) =>
      path.startsWith(`${folder}/`),
    );
    return [
      ...new Set(
        inside.map((path) => path.slice(folder.length + 1).split("/")[0] ?? ""),
      ),
    ];
  }

  public forget(sessionId: string): void {
    this.copies.delete(sessionId);
  }

  public keep(
    sessionId: string,
    copy: ConversationCopy,
  ): Promise<KeptConversation> {
    this.kept.push(sessionId);
    return Promise.resolve(this.keepNow(sessionId, copy));
  }

  public putBack(
    sessionId: string,
    place: ConversationPlace,
  ): Promise<PutBackConversation> {
    this.putBacks.push(sessionId);
    const found = this.copies.get(sessionId) ?? null;
    const copy = found?.conversationId === place.conversationId ? found : null;
    if (this.files.has(place.file)) {
      if (copy !== null) {
        this.putToolResultsBack(copy, place);
      }
      return Promise.resolve("present");
    }
    if (copy === null) {
      return Promise.resolve("no-copy");
    }
    this.write(place.file, copy.conversation);
    this.putToolResultsBack(copy, place);
    return Promise.resolve("put-back");
  }

  public carry(
    from: ConversationPlace,
    { folders, ...to }: ConversationDestination,
  ): Promise<void> {
    let aside: string | null = null;
    const source = this.files.get(from.file) ?? null;
    const target = this.files.get(to.file) ?? null;
    if (source === null) {
      return Promise.resolve();
    }
    if (target !== null && !source.content.startsWith(target.content)) {
      if (
        target.content.startsWith(source.content) ||
        target.mtimeMs >= source.mtimeMs
      ) {
        return Promise.resolve();
      }
      aside = this.setAside(to);
    } else if (target?.content === source.content) {
      return Promise.resolve();
    }
    const beside = `${besideOf(from)}/`;
    for (const [path, { content }] of Array.from(this.files)) {
      if (path.startsWith(beside)) {
        this.write(join(besideOf(to), path.slice(beside.length)), content);
      }
    }
    for (const folder of folders) {
      this.carryFolder(folder, aside);
    }
    this.write(to.file, source.content);
    return Promise.resolve();
  }

  public putBackFrom(from: string, place: ConversationPlace): Promise<void> {
    const source = this.read(from);
    if (source === null) {
      return Promise.reject(new Error(`no file at ${from}`));
    }
    if (this.files.has(place.file)) {
      return Promise.resolve();
    }
    const whole = source.slice(0, source.lastIndexOf("\n") + 1);
    if (whole === "") {
      return Promise.reject(
        new Error(`no whole line of a conversation in ${from}`),
      );
    }
    this.write(place.file, whole);
    return Promise.resolve();
  }

  public held(
    places: ReadonlyMap<string, ConversationPlace>,
  ): Promise<ReadonlySet<string>> {
    return Promise.resolve(
      new Set(
        [...places].flatMap(([sessionId, place]) =>
          this.contentOf(sessionId, place) === null ? [] : [sessionId],
        ),
      ),
    );
  }

  public lastLines(
    sessionId: string,
    { place, maxBytes }: ConversationEndRead,
  ): Promise<ConversationEnd | null> {
    const content = this.contentOf(sessionId, place);
    return Promise.resolve(
      content === null
        ? null
        : {
            lines: lastBufferLines(Buffer.from(content, "utf8"), { maxBytes }),
            whole: sizeOf(content) <= maxBytes,
          },
    );
  }

  public realPath(path: string): Promise<string | null> {
    return Promise.resolve(path);
  }

  private carryFolder({ from, to }: CarriedFolder, aside: string | null): void {
    const held = [...this.files];
    if (!held.some(([path]) => path.startsWith(`${from}/`))) {
      return;
    }
    for (const [path, file] of held) {
      if (path.startsWith(`${to}/`)) {
        this.files.delete(path);
        if (aside !== null) {
          this.files.set(
            join(aside, basename(to), path.slice(to.length + 1)),
            file,
          );
        }
      }
    }
    for (const [path, { content }] of held) {
      if (path.startsWith(`${from}/`)) {
        this.write(join(to, path.slice(from.length + 1)), content);
      }
    }
  }

  private setAside(place: ConversationPlace): string {
    const suffix = asideSuffix();
    const beside = `${besideOf(place)}/`;
    for (const [path, file] of Array.from(this.files)) {
      if (path === place.file) {
        this.files.set(`${path}${suffix}`, file);
        this.files.delete(path);
      } else if (path.startsWith(beside)) {
        this.files.set(
          `${besideOf(place)}${suffix}/${path.slice(beside.length)}`,
          file,
        );
        this.files.delete(path);
      }
    }
    return `${place.file}${suffix}.folders`;
  }

  private contentOf(
    sessionId: string,
    { conversationId, file }: ConversationPlace,
  ): string | null {
    const source = this.files.get(file) ?? null;
    if (source !== null && !source.link) {
      return source.content;
    }
    const copy = this.copies.get(sessionId) ?? null;
    return copy?.conversationId === conversationId ? copy.conversation : null;
  }

  private keepNow(
    sessionId: string,
    { place, at }: ConversationCopy,
  ): KeptConversation {
    const source = this.files.get(place.file) ?? null;
    if (source === null || source.link) {
      return "absent";
    }
    const size = sizeOf(source.content);
    if (size > this.limits.conversationBytes) {
      return "too-large";
    }
    if (
      isUnchanged(this.copies.get(sessionId) ?? null, {
        ...place,
        size,
        mtimeMs: source.mtimeMs,
      })
    ) {
      return "unchanged";
    }
    const toolResults = this.toolResultsToCopy(place);
    this.copiedCount += 1;
    this.copies.set(sessionId, {
      conversationId: place.conversationId,
      file: place.file,
      size,
      mtimeMs: source.mtimeMs,
      conversation: source.content,
      toolResults,
      copiedAt: at.getTime(),
      order: this.copiedCount,
      bytes:
        size +
        [...toolResults.values()].reduce(
          (total, content) => total + sizeOf(content),
          0,
        ),
    });
    this.evict(sessionId);
    return "kept";
  }

  private toolResultsToCopy(place: ConversationPlace): Map<string, string> {
    const folder = `${toolResultsOf(place)}/`;
    const found = new Map<string, string>();
    for (const [path, file] of this.files) {
      if (path.startsWith(folder) && !file.link) {
        found.set(path.slice(folder.length), file.content);
      }
    }
    return toolResultsFit([...found.values()].map(sizeOf), this.limits)
      ? found
      : new Map<string, string>();
  }

  private putToolResultsBack(copy: MemoryCopy, place: ConversationPlace): void {
    const folder = toolResultsOf(place);
    const present = [...this.files.keys()].some((path) =>
      path.startsWith(`${folder}/`),
    );
    if (present) {
      return;
    }
    for (const [relativePath, content] of copy.toolResults) {
      this.write(`${folder}/${relativePath}`, content);
    }
  }

  private evict(sessionId: string): void {
    let bytes = [...this.copies.values()].reduce(
      (total, copy) => total + copy.bytes,
      0,
    );
    const oldestFirst = [...this.copies.entries()]
      .filter(([id]) => id !== sessionId)
      .toSorted(
        ([, one], [, other]) =>
          one.copiedAt - other.copiedAt || one.order - other.order,
      );
    for (const [id, copy] of oldestFirst) {
      if (bytes <= this.limits.storeBytes) {
        return;
      }
      this.copies.delete(id);
      bytes -= copy.bytes;
    }
  }

  private now(): number {
    this.lastModified = Math.max(Date.now(), this.lastModified + 1);
    return this.lastModified;
  }
}
