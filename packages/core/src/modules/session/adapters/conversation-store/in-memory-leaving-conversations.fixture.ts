import type { SetAsideOutcome } from "@repo/core/libs/fs/leave-once-confirmed";
import {
  asideOf,
  neededOf,
  targetOf,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.constants";
import type {
  BroughtConversation,
  ConversationLeavingPort,
  HeldOfProven,
  LeavingConversation,
  ProvenConversation,
  ProvenFile,
  ProvenPutBack,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  hashOf,
  type MemoryCopy,
  type MemoryFile,
} from "@repo/core/modules/session/adapters/conversation-store/in-memory-sides.fixture";

interface InMemoryLeavingOptions {
  files: Map<string, MemoryFile>;
  write: (path: string, content: string) => void;
  copies: Map<string, MemoryCopy>;
  isInUse: (sessionId: string) => boolean;
}

interface Placed {
  proven: ProvenFile;
  file: string | null;
}

interface Aside {
  sessionId: string;
  copy: MemoryCopy;
  files: Map<string, MemoryFile>;
}

export class InMemoryLeavingConversations implements ConversationLeavingPort {
  private readonly aside = new Map<string, Aside>();

  public constructor(private readonly options: InMemoryLeavingOptions) {}

  public setAside(
    sessionId: string,
    { leavingId, copy, place }: LeavingConversation,
  ): Promise<SetAsideOutcome> {
    const { copies, files, isInUse } = this.options;
    const held = copies.get(sessionId) ?? null;
    if (
      held === null ||
      String(held.order) !== copy ||
      isInUse(sessionId) ||
      this.aside.has(leavingId)
    ) {
      return Promise.resolve("changed");
    }
    const own = (place?.beside ?? []).filter(
      ({ mentioned }) => mentioned === null,
    );
    const wanted: [string, number][] =
      place === null
        ? []
        : [
            [place.file, held.mtimeMs],
            ...[...held.beside].flatMap(
              ([path, { mtimeMs }]): [string, number][] => {
                const target = targetOf(own, path);
                return target === null ? [] : [[target.file, mtimeMs]];
              },
            ),
          ];
    const here = wanted.filter(([file]) => files.has(file));
    if (here.some(([file, mtimeMs]) => files.get(file)?.mtimeMs !== mtimeMs)) {
      return Promise.resolve("changed");
    }
    const taken = new Map<string, MemoryFile>();
    for (const [file] of here) {
      const found = files.get(file);
      if (found !== undefined) {
        taken.set(file, found);
        files.delete(file);
      }
    }
    copies.delete(sessionId);
    this.aside.set(leavingId, { sessionId, copy: held, files: taken });
    return Promise.resolve("set-aside");
  }

  public putBack(leavingId: string): Promise<void> {
    const aside = this.aside.get(leavingId) ?? null;
    if (aside !== null) {
      for (const [file, content] of aside.files) {
        this.options.files.set(file, content);
      }
      this.options.copies.set(aside.sessionId, aside.copy);
      this.aside.delete(leavingId);
    }
    return Promise.resolve();
  }

  public drop(leavingId: string): Promise<void> {
    this.aside.delete(leavingId);
    return Promise.resolve();
  }

  public holds(proven: ProvenConversation): Promise<HeldOfProven> {
    const placed = this.placed(proven);
    const main = placed.find((each) => each.proven.path === null)?.file ?? "";
    if (!this.options.files.has(main)) {
      return Promise.resolve("nothing");
    }
    return Promise.resolve(
      placed.every((each) => this.isHeld(each, this.wentOn(placed)))
        ? "all"
        : "other",
    );
  }

  public putProvenBack(
    { file: main, beside }: BroughtConversation,
    proven: ProvenConversation,
  ): Promise<ProvenPutBack> {
    const { files, write } = this.options;
    const brought = new Map<string | null, string>([
      [null, main],
      ...beside.map(({ path, file }): [string, string] => [path, file]),
    ]);
    const contentOf = (path: string | null) =>
      files.get(brought.get(path) ?? "")?.content ?? null;
    const placed = this.placed(proven);
    const wentOn = this.wentOn(placed);
    const wanted = placed.filter((each) => !this.isHeld(each, wentOn));
    const got = wanted.filter((each) => brought.has(each.proven.path));
    if (
      got.some(
        ({ proven: { path, sentHash } }) =>
          hashOf(contentOf(path) ?? "") !== sentHash,
      )
    ) {
      return Promise.resolve({ kind: "damaged" });
    }
    const { beside: places } = proven.place;
    const isLacking = neededOf(places).some(
      (path) =>
        !brought.has(path) && !files.has(targetOf(places, path)?.file ?? ""),
    );
    if (isLacking) {
      return Promise.resolve({ kind: "incomplete" });
    }
    for (const { proven: one, file } of got) {
      const before = file === null ? null : (files.get(file) ?? null);
      if (file !== null) {
        if (before !== null) {
          files.set(asideOf(file), before);
        }
        write(file, contentOf(one.path) ?? "");
      }
    }
    return Promise.resolve({
      kind: "put-back",
      lost: wanted.flatMap(({ proven: { path }, file }) =>
        path !== null && (file === null || !brought.has(path)) ? [path] : [],
      ),
    });
  }

  private placed({ place, files }: ProvenConversation): Placed[] {
    return files.map((proven) => ({
      proven,
      file:
        proven.path === null
          ? place.file
          : (targetOf(place.beside, proven.path)?.file ?? null),
    }));
  }

  private wentOn(placed: readonly Placed[]): boolean {
    const main = placed.find(({ proven }) => proven.path === null) ?? null;
    const size = this.options.files.get(main?.file ?? "")?.content.length ?? 0;
    return (
      main !== null && this.isHeld(main, false) && size > main.proven.bytes
    );
  }

  private isHeld(
    { proven: { bytes, hash, sentHash, isDatabase }, file }: Placed,
    wentOn: boolean,
  ): boolean {
    const found = this.options.files.get(file ?? "") ?? null;
    if (found === null || found.link) {
      return false;
    }
    const start = hashOf(
      Buffer.from(found.content).subarray(0, bytes).toString("utf8"),
    );
    if (isDatabase && hashOf(found.content) !== hash) {
      return wentOn && found.content.length >= bytes;
    }
    return start === hash || start === sentHash;
  }
}
