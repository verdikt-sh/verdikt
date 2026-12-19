import { join } from "node:path";

import type {
  McpDiskPort,
  McpFileAt,
} from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";

export class InMemoryMcpDiskAdapter implements McpDiskPort {
  private readonly files = new Map<string, string>();

  public write({ root, path }: McpFileAt, text: string): Promise<void> {
    this.files.set(join(root, path), text);
    return Promise.resolve();
  }

  public read({ root, path }: McpFileAt): Promise<string | null> {
    return Promise.resolve(this.files.get(join(root, path)) ?? null);
  }
}
