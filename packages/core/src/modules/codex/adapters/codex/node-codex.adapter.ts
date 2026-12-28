import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import type {
  CodexFiles,
  CodexPort,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import type { ProcessService } from "@repo/core/modules/process/process.service";

export interface NodeCodexOptions {
  folder: string;
}

export class NodeCodexAdapter implements CodexPort {
  public constructor(
    private readonly processes: ProcessService,
    private readonly options: NodeCodexOptions,
  ) {}

  public async stamp(executable: string): Promise<string | null> {
    try {
      const { dev, ino, size, mtimeMs } = await stat(executable);
      return [dev, ino, size, mtimeMs].join(":");
    } catch {
      return null;
    }
  }

  public async printedVersion(
    executable: string,
    { timeoutMs }: { timeoutMs: number },
  ): Promise<string | null> {
    try {
      const { exit, output } = await this.processes.readOutput({
        owner: { kind: "agent", id: "codex-version" },
        command: executable,
        args: ["--version"],
        cwd: "/",
        timeoutMs,
      });
      return exit.code === 0 ? output.trim() : null;
    } catch {
      return null;
    }
  }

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
