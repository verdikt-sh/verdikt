import { join } from "node:path";

import { SCRIPT_MAX_BYTES } from "@repo/core/libs/fs/script-file";
import { shownPath } from "@repo/core/libs/paths/shown-path";
import {
  type ScriptDiskPort,
  type ScriptFile,
  type ScriptFileInput,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";

export const IN_MEMORY_SCRIPT_HOME = "/fake/home";

type Entry = { kind: "file"; bytes: Uint8Array } | { kind: "link" };

const encoder = new TextEncoder();

export class InMemoryScriptDiskAdapter implements ScriptDiskPort {
  private readonly entries = new Map<string, Entry>();

  public write(path: string, content: string | Uint8Array): void {
    this.entries.set(path, {
      kind: "file",
      bytes: typeof content === "string" ? encoder.encode(content) : content,
    });
  }

  public link(path: string): void {
    this.entries.set(path, { kind: "link" });
  }

  public read({ worktree, path }: ScriptFileInput): Promise<ScriptFile> {
    const entry = this.entries.get(join(worktree, path)) ?? null;
    return Promise.resolve(this.fileOf(entry));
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
