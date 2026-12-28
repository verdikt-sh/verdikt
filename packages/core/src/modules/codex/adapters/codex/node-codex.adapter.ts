import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import type {
  CodexFiles,
  CodexPort,
} from "@repo/core/modules/codex/adapters/codex/codex.port";

export interface NodeCodexOptions {
  folder: string;
}

export class NodeCodexAdapter implements CodexPort {
  public readonly label = "Codex";

  public constructor(private readonly options: NodeCodexOptions) {}

  public async writeSchema(
    sessionId: string,
    schema: string,
  ): Promise<CodexFiles> {
    const files = this.filesOf(sessionId);
    await mkdir(this.options.folder, { recursive: true });
    await writeFile(files.schemaFile, schema, { mode: 0o600 });
    return files;
  }

  public async closingMessage(sessionId: string): Promise<string | null> {
    try {
      return await readFile(this.filesOf(sessionId).messageFile, "utf8");
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  }

  public async discard(sessionId: string): Promise<void> {
    const { schemaFile, messageFile } = this.filesOf(sessionId);
    await Promise.all([
      rm(schemaFile, { force: true }),
      rm(messageFile, { force: true }),
    ]);
  }

  public async discardLeftovers(): Promise<void> {
    await rm(this.options.folder, { recursive: true, force: true });
  }

  private filesOf(sessionId: string): CodexFiles {
    return {
      schemaFile: join(this.options.folder, `${sessionId}.schema.json`),
      messageFile: join(this.options.folder, `${sessionId}.message.json`),
    };
  }
}
