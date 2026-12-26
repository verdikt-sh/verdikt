import { homedir } from "node:os";

import {
  fileDigestAt,
  readScriptFile,
  scriptTextOf,
} from "@repo/core/libs/fs/script-file";
import type {
  McpDiskPort,
  McpFileAt,
} from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";
import type { McpCode } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

export class NodeMcpDiskAdapter implements McpDiskPort {
  public home(): string {
    return homedir();
  }

  public async read(file: McpFileAt): Promise<string | null> {
    const text = scriptTextOf(await readScriptFile(file));
    return text.kind === "file" ? text.content : null;
  }

  public async code(file: McpFileAt): Promise<McpCode> {
    const text = scriptTextOf(await readScriptFile(file));
    if (text.kind === "file") {
      return text;
    }
    const { kind } = text;
    if (kind === "missing" || kind === "other" || kind === "unreadable") {
      return { kind };
    }
    const digest = await fileDigestAt(file);
    return digest.kind === "digest"
      ? {
          kind: "hidden",
          why: kind,
          target: digest.target,
          sha256: digest.sha256,
        }
      : digest;
  }
}
