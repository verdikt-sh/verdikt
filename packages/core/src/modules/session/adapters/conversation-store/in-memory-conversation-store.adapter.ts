import { basename, join } from "node:path";

import { lastBufferLines } from "@repo/core/libs/fs/file-lines";
import {
  asideSuffix,
  besideOf,
  CONVERSATION_STORE_LIMITS,
  type ConversationStoreLimits,
  isUnchanged,
  neededOf,
  targetOf,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  BroughtConversation,
  CarriedFolder,
  ConversationDestination,
  ConversationCopy,
  ConversationEnd,
  ConversationEndRead,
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
import { InMemoryLeavingConversations } from "@repo/core/modules/session/adapters/conversation-store/in-memory-leaving-conversations.fixture";
import {
  sizeOf,
  isSameBeside,
  keptSidesOf,
  type MemoryCopy,
  type MemoryFile,
  sidesToCopy,
} from "@repo/core/modules/session/adapters/conversation-store/in-memory-sides.fixture";

export class InMemoryConversationStoreAdapter implements ConversationStorePort {
  public readonly kept: string[] = [];
  public readonly putBacks: string[] = [];
  private readonly files = new Map<string, MemoryFile>();
  private readonly keptCopies = new Map<string, MemoryCopy>();
  private lastModified = 0;
  private copiedCount = 0;
  private readonly inUse = new Map<string, number>();
  private readonly replaced = new Map<string, MemoryCopy[]>();
  public readonly leaving = new InMemoryLeavingConversations({
    files: this.files,
    write: (path, content) => {
      this.write(path, content);
    },
    copies: this.keptCopies,
    isInUse: (sessionId) => this.inUse.has(sessionId),
  });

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
    const inside = [...this.files.keys()]
      .filter((path) => path.startsWith(`${folder}/`))
      .map((path) => path.slice(folder.length + 1).split("/")[0] ?? "");
    return [...new Set(inside)];
  }

  public copies(): Promise<StoredConversationCopy[]> {
    return Promise.resolve(
      [...this.keptCopies].map(([sessionId, { bytes, copiedAt }]) => ({
        sessionId,
        bytes,
        copiedAt: new Date(copiedAt),
      })),
    );
  }

  public drop(sessionIds: readonly string[]): Promise<string[]> {
    return Promise.resolve(
      sessionIds.filter(
        (sessionId) =>
          !this.inUse.has(sessionId) && this.keptCopies.delete(sessionId),
      ),
    );
  }

  public forget(sessionId: string): void {
    this.keptCopies.delete(sessionId);
  }

  public keep(
    sessionId: string,
    copy: ConversationCopy & KeepOptions,
  ): Promise<KeptConversation> {
    this.kept.push(sessionId);
    return Promise.resolve(this.keepNow(sessionId, copy));
  }

  public putBack(
    sessionId: string,
    place: LocatedConversation,
  ): Promise<PutBackConversation> {
    this.putBacks.push(sessionId);
    const copy = this.copyOf(sessionId, place);
    if (this.files.has(place.file)) {
      if (copy !== null) {
        this.putSidesBack(copy, place);
      }
      return Promise.resolve("present");
    }
    if (copy === null || this.lacks(place, new Set(copy.beside.keys()))) {
      return Promise.resolve("no-copy");
    }
    this.write(place.file, copy.conversation);
    this.putSidesBack(copy, place);
    return Promise.resolve("put-back");
  }

  public unpack(sessionId: string, to: ConversationPlace): Promise<boolean> {
    const copy = this.keptCopies.get(sessionId) ?? null;
    if (copy?.conversationId !== to.conversationId) {
      return Promise.resolve(false);
    }
    this.write(to.file, copy.conversation);
    return Promise.resolve(true);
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

  public putBackFrom(
    { file: from, beside }: BroughtConversation,
    place: LocatedConversation,
  ): Promise<"put-back" | "incomplete"> {
    if (
      !this.files.has(place.file) &&
      this.lacks(place, new Set(beside.map(({ path }) => path)))
    ) {
      return Promise.resolve("incomplete");
    }
    for (const { path, file } of beside) {
      const target = targetOf(place.beside, path)?.file ?? null;
      if (target !== null && !this.files.has(target)) {
        this.write(target, this.read(file) ?? "");
      }
    }
    const source = this.read(from);
    if (source === null) {
      return Promise.reject(new Error(`no file at ${from}`));
    }
    if (this.files.has(place.file)) {
      return Promise.resolve("put-back");
    }
    const whole = source.slice(0, source.lastIndexOf("\n") + 1);
    if (whole === "") {
      return Promise.reject(
        new Error(`no whole line of a conversation in ${from}`),
      );
    }
    this.write(place.file, whole);
    return Promise.resolve("put-back");
  }

  public isWhole(
    sessionId: string,
    place: LocatedConversation,
  ): Promise<boolean> {
    const source = this.files.get(place.file) ?? null;
    const copy = this.copyOf(sessionId, place);
    return Promise.resolve(
      (source !== null && !source.link) ||
        (copy !== null && !this.lacks(place, new Set(copy.beside.keys()))),
    );
  }

  public keptWhole(
    sessionId: string,
    conversationId: string,
  ): Promise<KeptWhole | null> {
    const copy = this.keptCopies.get(sessionId) ?? null;
    if (copy?.conversationId !== conversationId) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      copy: String(copy.order),
      bytes: sizeOf(copy.conversation),
      source: { size: copy.size, mtimeMs: copy.mtimeMs },
      files: keptSidesOf(copy.beside),
      leftBehind: copy.leftBehind,
    });
  }

  public async *readKept(
    sessionId: string,
    { copy, path }: KeptRead,
  ): AsyncIterable<Uint8Array> {
    const kept =
      [
        this.keptCopies.get(sessionId) ?? null,
        ...(this.replaced.get(sessionId) ?? []),
      ].find((each) => String(each?.order) === copy) ?? null;
    const content =
      path === null
        ? (kept?.conversation ?? null)
        : (kept?.beside.get(path)?.content ?? null);
    if (content === null) {
      throw new Error(`no copy ${copy} of ${sessionId}`);
    }
    yield* await Promise.resolve([Buffer.from(content, "utf8")]);
  }

  public async *valuesOf(
    sessionId: string,
    read: KeptRead,
  ): AsyncIterable<Uint8Array> {
    yield* this.readKept(sessionId, read);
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
      this.inUse.set(sessionId, left);
      if (left === 0) {
        this.inUse.delete(sessionId);
        this.replaced.delete(sessionId);
      }
    }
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

  private copyOf(
    sessionId: string,
    { conversationId }: ConversationPlace,
  ): MemoryCopy | null {
    const copy = this.keptCopies.get(sessionId) ?? null;
    return copy?.conversationId === conversationId ? copy : null;
  }

  private lacks(
    { beside }: LocatedConversation,
    held: ReadonlySet<string>,
  ): boolean {
    return neededOf(beside).some(
      (path) =>
        !held.has(path) &&
        !this.files.has(targetOf(beside, path)?.file ?? path),
    );
  }

  private contentOf(
    sessionId: string,
    place: ConversationPlace,
  ): string | null {
    const source = this.files.get(place.file) ?? null;
    if (source !== null && !source.link) {
      return source.content;
    }
    return this.copyOf(sessionId, place)?.conversation ?? null;
  }

  private keepNow(
    sessionId: string,
    { place, at, onlyAdds }: ConversationCopy & KeepOptions,
  ): KeptConversation {
    const source = this.files.get(place.file) ?? null;
    if (source === null || source.link) {
      return "absent";
    }
    const size = sizeOf(source.content);
    if (size > this.limits.conversationBytes) {
      return "too-large";
    }
    const before = this.copyOf(sessionId, place);
    if (onlyAdds && !source.content.startsWith(before?.conversation ?? "")) {
      return "replaced";
    }
    const { beside, leftBehind } = sidesToCopy(this.files, {
      places: place.beside,
      before: before?.beside ?? null,
      limits: this.limits,
    });
    if (
      isUnchanged(before, { ...place, size, mtimeMs: source.mtimeMs }) &&
      isSameBeside(before?.beside ?? null, beside)
    ) {
      return "unchanged";
    }
    this.keepReplaced(sessionId);
    this.copiedCount += 1;
    this.keptCopies.set(sessionId, {
      conversationId: place.conversationId,
      file: place.file,
      size,
      mtimeMs: source.mtimeMs,
      conversation: source.content,
      beside,
      leftBehind,
      order: this.copiedCount,
      copiedAt: at.getTime(),
      bytes:
        size +
        [...beside.values()].reduce(
          (total, { content }) => total + sizeOf(content),
          0,
        ),
    });
    return "kept";
  }

  private keepReplaced(sessionId: string): void {
    const before = this.keptCopies.get(sessionId) ?? null;
    if (before !== null && this.inUse.has(sessionId)) {
      const others = this.replaced.get(sessionId) ?? [];
      this.replaced.set(sessionId, [...others, before]);
    }
  }

  private putSidesBack(copy: MemoryCopy, place: LocatedConversation): void {
    for (const [path, { content }] of copy.beside) {
      const target = targetOf(place.beside, path)?.file ?? null;
      if (target !== null && !this.files.has(target)) {
        this.write(target, content);
      }
    }
  }

  private now(): number {
    this.lastModified = Math.max(Date.now(), this.lastModified + 1);
    return this.lastModified;
  }
}
