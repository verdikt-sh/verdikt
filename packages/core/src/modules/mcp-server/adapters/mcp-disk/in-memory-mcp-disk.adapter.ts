import { join } from "node:path";

import type {
  McpDiskPort,
  McpFileAt,
} from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";
import type { McpCode } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

export const IN_MEMORY_HOME = "/fake/home";

export class InMemoryMcpDiskAdapter implements McpDiskPort {
  private readonly files = new Map<string, McpCode>();

  public home(): string {
    return IN_MEMORY_HOME;
  }

  public write(file: McpFileAt, text: string): Promise<void> {
    return this.put(file, { kind: "file", content: text });
  }

  public put({ root, path }: McpFileAt, code: McpCode): Promise<void> {
    this.files.set(join(root, path), code);
    return Promise.resolve();
  }

  public async read(file: McpFileAt): Promise<string | null> {
    const code = await this.code(file);
    return code.kind === "file" ? code.content : null;
  }

  public code({ root, path }: McpFileAt): Promise<McpCode> {
    return Promise.resolve(
      this.files.get(join(root, path)) ?? { kind: "missing" },
    );
  }
}
