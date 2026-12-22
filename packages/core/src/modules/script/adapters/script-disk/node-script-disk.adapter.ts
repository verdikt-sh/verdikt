import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, normalize, sep } from "node:path";

import { readScriptFile, strictUtf8 } from "@repo/core/libs/fs/script-file";
import { shownPath } from "@repo/core/libs/paths/shown-path";
import type {
  ScriptCopyInput,
  ScriptCopy,
  ScriptDiskPort,
  ScriptFile,
  ScriptFileInput,
  ScriptWriteInput,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";

const SCRATCH_PREFIX = "verdikt-step-test-";

const COPY_PREFIX = "verdikt-script-";

const OWNER_ONLY = 0o600;

export class NodeScriptDiskAdapter implements ScriptDiskPort {
  public async read({ worktree, path }: ScriptFileInput): Promise<ScriptFile> {
    const read = await readScriptFile({ root: worktree, path });
    switch (read.kind) {
      case "file": {
        const content = strictUtf8(read.bytes);
        return content === null
          ? { kind: "unreadable", reason: "not-utf8" }
          : { kind: "found", content };
      }
      case "missing":
        return { kind: "absent" };
      case "too-big":
        return { kind: "unreadable", reason: "too-big" };
      case "link":
      case "other":
        return { kind: "unreadable", reason: "not-a-file" };
      case "unreadable":
        break;
    }
    return { kind: "unreadable", reason: "unreadable" };
  }

  public async scratch(): Promise<string> {
    return realpath(await mkdtemp(join(tmpdir(), SCRATCH_PREFIX)));
  }

  public async writeScript({
    worktree,
    path,
    content,
  }: ScriptWriteInput): Promise<boolean> {
    const below = normalize(path);
    if (isAbsolute(below) || below === ".." || below.startsWith(`..${sep}`)) {
      return false;
    }
    const full = join(worktree, below);
    try {
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, content);
      return true;
    } catch {
      return false;
    }
  }

  public async copyOf({ name, content }: ScriptCopyInput): Promise<ScriptCopy> {
    const folder = await realpath(await mkdtemp(join(tmpdir(), COPY_PREFIX)));
    const path = join(folder, basename(name));
    try {
      await writeFile(path, content, { mode: OWNER_ONLY, flag: "wx" });
    } catch (error) {
      await this.discard(folder);
      throw error;
    }
    return { folder, path };
  }

  public async discard(folder: string): Promise<void> {
    await rm(folder, { recursive: true, force: true });
  }

  public shown(path: string): string {
    return shownPath({ path, home: homedir() });
  }
}
