import { posix } from "node:path";

import type {
  VariantCopyInput,
  VariantDiskPort,
  VariantFileStat,
  VariantWriteInput,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";

const IGNORE_EVERYTHING = "*\n";

export class InMemoryVariantDiskAdapter implements VariantDiskPort {
  private readonly texts = new Map<string, string>();

  private readonly times = new Map<string, string>();

  private readonly folders = new Set<string>();

  public put(path: string, text: string): void {
    this.set(path, text);
  }

  public read(path: string): string | null {
    return this.texts.get(path) ?? null;
  }

  public pathsUnder(folder: string): string[] {
    return [...this.texts.keys()]
      .filter((path) => path.startsWith(`${folder}/`))
      .map((path) => path.slice(folder.length + 1))
      .toSorted();
  }

  public exists(path: string): Promise<boolean> {
    return Promise.resolve(
      this.texts.has(path) ||
        this.folders.has(path) ||
        this.pathsUnder(path).length > 0,
    );
  }

  public createFolder(path: string): Promise<boolean> {
    this.folders.add(path);
    return Promise.resolve(true);
  }

  public async clone({ from, to }: VariantCopyInput): Promise<boolean> {
    for (const end of ["", "-wal", "-shm"]) {
      await this.replace({ from: `${from}${end}`, to: `${to}${end}` });
    }
    return true;
  }

  public replace({ from, to }: VariantCopyInput): Promise<boolean> {
    const file = this.texts.get(from);
    const inside = this.pathsUnder(from).map((path): [string, string] => [
      path,
      this.texts.get(`${from}/${path}`) ?? "",
    ]);
    this.drop(to);
    if (file !== undefined) {
      this.set(to, file);
    }
    for (const [path, text] of inside) {
      this.set(`${to}/${path}`, text);
    }
    return Promise.resolve(true);
  }

  public copyFile({ from, to }: VariantCopyInput): Promise<boolean> {
    const text = this.texts.get(from);
    if (text !== undefined) {
      this.set(to, text);
    }
    return Promise.resolve(text !== undefined);
  }

  public write({ path, bytes }: VariantWriteInput): Promise<boolean> {
    this.set(path, new TextDecoder().decode(bytes));
    return Promise.resolve(true);
  }

  public files(folder: string): Promise<string[]> {
    return Promise.resolve(
      this.pathsUnder(folder).filter((path) => !path.includes("/")),
    );
  }

  public bytesOf(path: string): Promise<Uint8Array | null> {
    const text = this.texts.get(path);
    return Promise.resolve(
      text === undefined ? null : new TextEncoder().encode(text),
    );
  }

  public statOf(path: string): Promise<VariantFileStat | null> {
    const text = this.texts.get(path);
    const at = this.times.get(path);
    return Promise.resolve(
      text === undefined || at === undefined
        ? null
        : { bytes: new TextEncoder().encode(text).length, at },
    );
  }

  public sameFile({ from, to }: VariantCopyInput): Promise<boolean> {
    const left = this.texts.get(from);
    return Promise.resolve(left !== undefined && left === this.texts.get(to));
  }

  public remove(path: string): Promise<boolean> {
    this.drop(path);
    return Promise.resolve(true);
  }

  public ignoreAll(folder: string): Promise<boolean> {
    this.set(posix.join(folder, ".gitignore"), IGNORE_EVERYTHING);
    return Promise.resolve(true);
  }

  private set(path: string, text: string): void {
    this.texts.set(path, text);
    this.times.set(path, new Date().toISOString());
  }

  private drop(path: string): void {
    for (const folder of this.folders) {
      if (folder === path || folder.startsWith(`${path}/`)) {
        this.folders.delete(folder);
      }
    }
    for (const known of this.texts.keys()) {
      if (known === path || known.startsWith(`${path}/`)) {
        this.texts.delete(known);
        this.times.delete(known);
      }
    }
  }
}
