import {
  LOCKED_COPIES_IGNORE,
  type LockedCopiesDiskPort,
  type LockedCopiesRemoveInput,
  type LockedCopiesWriteInput,
  type LockedCopiesWritten,
} from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import type { LockedCopiesPathDomainService } from "@repo/core/modules/worktree/domain/services/locked-copies-path/locked-copies-path.domain-service";

export class InMemoryLockedCopiesDiskAdapter implements LockedCopiesDiskPort {
  readonly #worktrees = new Map<string, Map<string, Uint8Array>>();
  public readonly writes: LockedCopiesWriteInput[] = [];

  public constructor(private readonly paths: LockedCopiesPathDomainService) {}

  public write(input: LockedCopiesWriteInput): Promise<LockedCopiesWritten> {
    return Promise.resolve().then(() => this.written(input));
  }

  public remove({
    worktreePath,
    folder,
  }: LockedCopiesRemoveInput): Promise<void> {
    return Promise.resolve().then(() => this.removed(worktreePath, folder));
  }

  private removed(worktreePath: string, folder: string): void {
    this.paths.refuseOutsideTheFolder({ folder, paths: [] });
    const files =
      this.#worktrees.get(worktreePath) ?? new Map<string, Uint8Array>();
    const leaving = [...files.keys()].filter((path) =>
      path.startsWith(`${folder}/`),
    );
    for (const path of leaving) {
      files.delete(path);
    }
  }

  private written(input: LockedCopiesWriteInput): LockedCopiesWritten {
    const { worktreePath, content } = input;
    this.paths.refuseOutsideTheFolder({
      folder: content.folder,
      paths: [...content.files.map(({ path }) => path), ...content.kept],
    });
    this.writes.push(input);
    const files =
      this.#worktrees.get(worktreePath) ?? new Map<string, Uint8Array>();
    this.#worktrees.set(worktreePath, files);
    if (!files.has(LOCKED_COPIES_IGNORE.name)) {
      files.set(
        LOCKED_COPIES_IGNORE.name,
        new TextEncoder().encode(LOCKED_COPIES_IGNORE.text),
      );
    }
    const prefix = `${content.folder}/`;
    const staying = new Set([
      ...content.files.map(({ path }) => `${prefix}${path}`),
      ...content.kept.map((path) => `${prefix}${path}`),
    ]);
    const leaving = [...files.keys()].filter(
      (path) => path.startsWith(prefix) && !staying.has(path),
    );
    for (const path of leaving) {
      files.delete(path);
    }
    for (const file of content.files) {
      files.set(`${prefix}${file.path}`, Uint8Array.from(file.content));
    }
    return { written: content.files.length, removed: leaving.length };
  }

  public shown(worktreePath: string): Record<string, string> {
    const files = this.#worktrees.get(worktreePath) ?? null;
    if (files === null) {
      return {};
    }
    const decoder = new TextDecoder();
    const shown: Record<string, string> = {};
    for (const [path, content] of files) {
      const segments = path.split("/");
      for (let depth = 1; depth < segments.length; depth += 1) {
        shown[`${segments.slice(0, depth).join("/")}/`] = "";
      }
      shown[path] = decoder.decode(content);
    }
    return shown;
  }
}
