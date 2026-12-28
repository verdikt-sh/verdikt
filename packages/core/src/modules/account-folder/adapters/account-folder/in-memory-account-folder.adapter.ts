import { basename, dirname, sep } from "node:path";

import { removalStopped } from "@repo/core/modules/account-folder/adapters/account-folder/account-folder.constants";
import type {
  AccountFolderOptions,
  AccountFolderPort,
  FolderEntry,
  WrittenText,
} from "@repo/core/modules/account-folder/adapters/account-folder/account-folder.port";

type InMemoryEntry =
  | { kind: "file"; text: string }
  | { kind: "folder" }
  | { kind: "link"; target: string };

const DEFAULT_OPTIONS: AccountFolderOptions = {
  root: "/verdikt/accounts",
};

export class InMemoryAccountFolderAdapter implements AccountFolderPort {
  private readonly entries = new Map<string, InMemoryEntry>();
  private readonly refusedFolders = new Set<string>();
  private readonly unreadable = new Set<string>();
  private makeFolderPause: {
    reached: PromiseWithResolvers<void>;
    release: Promise<void>;
  } | null = null;

  public constructor(
    private readonly options: AccountFolderOptions = DEFAULT_OPTIONS,
  ) {}

  public root(): string {
    return this.options.root;
  }

  public entryAt(path: string): Promise<FolderEntry> {
    if (this.unreadable.has(path)) {
      return Promise.reject(new Error(`EACCES: ${path}`));
    }
    const found = this.entries.get(path);
    return Promise.resolve(found === undefined ? "missing" : found.kind);
  }

  public foldersIn(path: string): Promise<string[]> {
    return Promise.resolve(
      [...this.entries]
        .filter(
          ([known, { kind }]) => kind === "folder" && dirname(known) === path,
        )
        .map(([known]) => basename(known))
        .toSorted(),
    );
  }

  public readText(path: string): Promise<string | null> {
    return Promise.resolve(this.textOf(path));
  }

  public removeLeftovers(): Promise<void> {
    return Promise.resolve();
  }

  public async makeFolder(path: string): Promise<void> {
    const pause = this.makeFolderPause;
    if (pause !== null) {
      this.makeFolderPause = null;
      pause.reached.resolve();
      await pause.release;
    }
    for (
      let folder = path;
      !this.entries.has(folder) && dirname(folder) !== folder;
      folder = dirname(folder)
    ) {
      this.putFolder(folder);
    }
  }

  public writeNewFile({ path, text }: WrittenText): Promise<void> {
    if (this.entries.has(path)) {
      return Promise.reject(new Error(`EEXIST: ${path}`));
    }
    this.putFile(path, text);
    return Promise.resolve();
  }

  public realPath(path: string): Promise<string | null> {
    let real = path;
    let found = this.entries.get(real);
    while (found?.kind === "link") {
      real = found.target;
      found = this.entries.get(real);
    }
    return Promise.resolve(found === undefined ? null : real);
  }

  public replaceFile({ path, text }: WrittenText): Promise<void> {
    this.putFile(path, text);
    return Promise.resolve();
  }

  public link(target: string, path: string): Promise<void> {
    if (this.entries.has(path)) {
      return Promise.reject(new Error(`EEXIST: ${path}`));
    }
    if (this.refusedFolders.has(dirname(path))) {
      return Promise.reject(new Error(`EACCES: ${path}`));
    }
    this.putLink(path, target);
    return Promise.resolve();
  }

  public removeFolder(folder: string): Promise<void> {
    const found = this.entries.get(folder);
    if (found === undefined) {
      return Promise.resolve();
    }
    if (found.kind !== "folder") {
      return Promise.reject(removalStopped(folder));
    }
    this.forget(folder);
    return Promise.resolve();
  }

  public failEntryAt(path: string): void {
    this.unreadable.add(path);
  }

  public pauseNextMakeFolder(release: Promise<void>): Promise<void> {
    const reached = Promise.withResolvers<void>();
    this.makeFolderPause = { reached, release };
    return reached.promise;
  }

  public refuseLinksIn(folder: string): void {
    this.refusedFolders.add(folder);
  }

  public putFile(path: string, text: string): void {
    this.entries.set(path, { kind: "file", text });
  }

  public putLink(path: string, target: string): void {
    this.entries.set(path, { kind: "link", target });
  }

  public putFolder(path: string): void {
    this.entries.set(path, { kind: "folder" });
  }

  public forget(path: string): void {
    for (const known of Array.from(this.entries.keys())) {
      if (`${known}${sep}`.startsWith(`${path}${sep}`)) {
        this.entries.delete(known);
      }
    }
  }

  public isFolder(path: string): boolean {
    return this.entries.get(path)?.kind === "folder";
  }

  public linkOf(path: string): string | null {
    const found = this.entries.get(path);
    return found?.kind === "link" ? found.target : null;
  }

  public textOf(path: string): string | null {
    const found = this.entries.get(path);
    return found?.kind === "file" ? found.text : null;
  }

  public pathsUnder(folder: string): string[] {
    return [...this.entries.keys()]
      .filter((path) => path.startsWith(`${folder}${sep}`))
      .toSorted();
  }
}
