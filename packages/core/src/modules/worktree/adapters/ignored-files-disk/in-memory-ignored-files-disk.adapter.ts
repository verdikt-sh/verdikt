import { dirname } from "node:path";

import {
  holdsProtected,
  isProtectedName,
} from "@repo/core/libs/fs/protected-names";
import {
  type FileSetAside,
  type FindIgnoredInput,
  type IgnoredFile,
  type IgnoredFilesDiskPort,
  type IgnoredFilesFound,
  type LeftAsideInput,
  type WorktreePathInput,
  type WorktreePathsInput,
} from "@repo/core/modules/worktree/adapters/ignored-files-disk/ignored-files-disk.port";

function isAtOrUnder(path: string, top: string): boolean {
  return path === top || path.startsWith(`${top}/`);
}

function sum(files: ReadonlyMap<string, number>): number {
  return [...files.values()].reduce((total, size) => total + size, 0);
}

interface HeldAside {
  inside: ReadonlyMap<string, number>;
  file: FileSetAside;
  at: Date;
}

export class InMemoryIgnoredFilesDiskAdapter implements IgnoredFilesDiskPort {
  private readonly files = new Map<string, Map<string, number>>();
  private readonly aside = new Map<string, HeldAside>();
  private asides = 0;

  public write({
    worktree,
    path,
    bytes,
  }: WorktreePathInput & { bytes: number }): void {
    const files = this.files.get(worktree) ?? new Map<string, number>();
    files.set(path, bytes);
    this.files.set(worktree, files);
  }

  public has(input: WorktreePathInput): boolean {
    return this.under(input).size > 0;
  }

  public find({
    worktree,
    ignored,
    matches,
  }: FindIgnoredInput): Promise<IgnoredFilesFound> {
    const files = new Map<string, IgnoredFile>();
    const held = new Set<string>();
    for (const listed of ignored) {
      const top = listed.replace(/\/$/u, "");
      const from = top.split("/").length;
      for (const [path] of this.under({ worktree, path: top })) {
        const names = path.split("/");
        const at = names.findIndex(
          (_, index) =>
            index + 1 >= from && matches(names.slice(0, index + 1).join("/")),
        );
        if (at === -1) {
          continue;
        }
        const match = names.slice(0, at + 1).join("/");
        if (this.isHeld({ worktree, path: match })) {
          held.add(match);
        } else {
          files.set(match, {
            path: match,
            bytes: sum(this.under({ worktree, path: match })),
          });
        }
      }
    }
    return Promise.resolve({ files: [...files.values()], held: [...held] });
  }

  public setAside(input: WorktreePathInput): Promise<FileSetAside | null> {
    const inside = this.under(input);
    if (inside.size === 0 || this.isHeld(input)) {
      return Promise.resolve(null);
    }
    this.asides += 1;
    const aside = `aside-${this.asides}`;
    const file = { ...input, aside };
    this.aside.set(aside, { inside, file, at: new Date() });
    for (const path of inside.keys()) {
      this.files.get(input.worktree)?.delete(path);
    }
    return Promise.resolve(file);
  }

  public putBack({ worktree, path, aside }: FileSetAside): Promise<void> {
    if (!this.has({ worktree, path })) {
      for (const [one, bytes] of this.aside.get(aside)?.inside ?? []) {
        this.write({ worktree, path: one, bytes });
      }
      this.aside.delete(aside);
    }
    return Promise.resolve();
  }

  public discard({ aside }: FileSetAside): Promise<number | null> {
    const held = this.aside.get(aside) ?? null;
    this.aside.delete(aside);
    return Promise.resolve(held && sum(held.inside));
  }

  public async clearLeftAside({
    folder,
    before,
  }: LeftAsideInput): Promise<void> {
    for (const { file, at } of this.aside.values()) {
      if (dirname(file.worktree) === folder && at < before) {
        await this.putBack(file);
      }
    }
  }

  public sizesOf({
    worktree,
    paths,
  }: WorktreePathsInput): Promise<IgnoredFile[]> {
    return Promise.resolve(
      paths.flatMap((path) => {
        const bytes = this.files.get(worktree)?.get(path);
        return bytes === undefined ? [] : [{ path, bytes }];
      }),
    );
  }

  private under({ worktree, path }: WorktreePathInput): Map<string, number> {
    return new Map(
      [...(this.files.get(worktree) ?? [])].filter(([one]) =>
        isAtOrUnder(one, path),
      ),
    );
  }

  private isHeld(input: WorktreePathInput): boolean {
    const names = Map.groupBy(
      [...this.under(input).keys()].flatMap((path) => {
        const parts = path.split("/");
        return parts.map((name, at) => ({
          folder: parts.slice(0, at).join("/"),
          name,
        }));
      }),
      ({ folder }) => folder,
    );
    return (
      input.path.split("/").some(isProtectedName) ||
      [...names].some(
        ([folder, held]) =>
          isAtOrUnder(folder, input.path) &&
          holdsProtected(held.map(({ name }) => name)),
      )
    );
  }
}
