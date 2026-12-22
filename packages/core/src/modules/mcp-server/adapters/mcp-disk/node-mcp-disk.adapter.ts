import { readScriptFile, strictUtf8 } from "@repo/core/libs/fs/script-file";
import type {
  McpDiskPort,
  McpFileAt,
} from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";

export class NodeMcpDiskAdapter implements McpDiskPort {
  public async read(file: McpFileAt): Promise<string | null> {
    const read = await readScriptFile(file);
    return read.kind === "file" ? strictUtf8(read.bytes) : null;
  }
}
