import { basename, isAbsolute, join, normalize, sep } from "node:path";

import { SCRIPT_MAX_BYTES } from "@repo/core/libs/fs/script-file";
import { shownPath } from "@repo/core/libs/paths/shown-path";
import {
  type ScriptCopyInput,
  type ScriptCopy,
  type ScriptDiskPort,
  type ScriptFile,
  type ScriptFileInput,
  type ScriptWriteInput,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";

export const IN_MEMORY_SCRIPT_HOME = "/fake/home";

export const IN_MEMORY_SCRATCH = "/fake/tmp/verdikt-step-test-";

export const IN_MEMORY_COPIES = "/fake/tmp/verdikt-script-";

type Entry = { kind: "file"; bytes: Uint8Array } | { kind: "link" };

const encoder = new TextEncoder();

export class InMemoryScriptDiskAdapter implements ScriptDiskPort {
  private readonly entries = new Map<string, Entry>();
  private readonly folders = new Set<string>();
  private readonly modes = new Map<string, number>();
  private scratches = 0;

  public scratchFolders(): string[] {
    return [...this.folders];
  }

  public write(path: string, content: string | Uint8Array): void {
    this.entries.set(path, {
      kind: "file",
      bytes: typeof content === "string" ? encoder.encode(content) : content,
    });
  }

  public remove(path: string): void {
    this.entries.delete(path);
  }

  public modeOf(path: string): number | null {
    return this.modes.get(path) ?? null;
  }

  public link(path: string): void {
    this.entries.set(path, { kind: "link" });
  }

  public read({ worktree, path }: ScriptFileInput): Promise<ScriptFile> {
    const entry = this.entries.get(join(worktree, path)) ?? null;
    return Promise.resolve(this.fileOf(entry));
  }

  public scratch(): Promise<string> {
    this.scratches += 1;
    const folder = `${IN_MEMORY_SCRATCH}${this.scratches}`;
    this.folders.add(folder);
    return Promise.resolve(folder);
  }

  public writeScript({
    worktree,
    path,
    content,
  }: ScriptWriteInput): Promise<boolean> {
    const below = normalize(path);
    if (isAbsolute(below) || below === ".." || below.startsWith(`..${sep}`)) {
      return Promise.resolve(false);
    }
    this.write(join(worktree, below), content);
    return Promise.resolve(true);
  }

  public copyOf({ name, content }: ScriptCopyInput): Promise<ScriptCopy> {
    let index = 1;
    while (this.folders.has(`${IN_MEMORY_COPIES}${index}`)) {
      index += 1;
    }
    const folder = `${IN_MEMORY_COPIES}${index}`;
    const path = join(folder, basename(name));
    this.folders.add(folder);
    this.write(path, content);
    this.modes.set(path, 0o600);
    return Promise.resolve({ folder, path });
  }

  public discard(folder: string): Promise<void> {
    this.folders.delete(folder);
    for (const path of this.entries.keys()) {
      if (path.startsWith(`${folder}/`)) {
        this.entries.delete(path);
        this.modes.delete(path);
      }
    }
    return Promise.resolve();
  }

  public shown(path: string): string {
    return shownPath({ path, home: IN_MEMORY_SCRIPT_HOME });
  }

  private fileOf(entry: Entry | null): ScriptFile {
    if (entry === null) {
      return { kind: "absent" };
    }
    if (entry.kind === "link") {
      return { kind: "unreadable", reason: "not-a-file" };
    }
    if (entry.bytes.length > SCRIPT_MAX_BYTES) {
      return { kind: "unreadable", reason: "too-big" };
    }
    try {
      return {
        kind: "found",
        content: new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(entry.bytes),
      };
    } catch {
      return { kind: "unreadable", reason: "not-utf8" };
    }
  }
}
