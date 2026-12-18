import { homedir } from "node:os";

import { readScriptFile, strictUtf8 } from "@repo/core/libs/fs/script-file";
import { shownPath } from "@repo/core/libs/paths/shown-path";
import type {
  ScriptDiskPort,
  ScriptFile,
  ScriptFileInput,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";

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

  public shown(path: string): string {
    return shownPath({ path, home: homedir() });
  }
}
