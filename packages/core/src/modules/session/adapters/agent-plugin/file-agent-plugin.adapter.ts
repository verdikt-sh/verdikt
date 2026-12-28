import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { AgentPluginFilesMapper } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin-files.mapper";
import {
  AGENT_COMMAND_PATH,
  AGENT_PLUGIN_FOLDER_MODE,
  type AgentPluginFile,
  SESSION_COMMAND_FOLDER,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.constants";
import type {
  AgentPluginPort,
  WrittenAgentPlugin,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";

export interface FileAgentPluginOptions {
  folder: string;
  executable: string | null;
  client: string | null;
}

export class FileAgentPluginAdapter implements AgentPluginPort {
  private readonly files = new AgentPluginFilesMapper();
  private ensured: Promise<WrittenAgentPlugin | null> | null = null;

  public constructor(private readonly options: FileAgentPluginOptions) {}

  public ensure(): Promise<WrittenAgentPlugin | null> {
    this.ensured ??= this.written().catch((error: unknown) => {
      this.ensured = null;
      throw error;
    });
    return this.ensured;
  }

  private async written(): Promise<WrittenAgentPlugin | null> {
    const { folder, executable, client } = this.options;
    if (executable === null) {
      return null;
    }
    await mkdir(folder, { recursive: true, mode: AGENT_PLUGIN_FOLDER_MODE });
    await chmod(folder, AGENT_PLUGIN_FOLDER_MODE);
    for (const file of this.files.filesOf({ folder, executable, client })) {
      await this.kept(file);
    }
    return {
      folder,
      command: join(folder, AGENT_COMMAND_PATH),
      commandFolder:
        client === null ? null : join(folder, SESSION_COMMAND_FOLDER),
    };
  }

  private async kept({ path, content, mode }: AgentPluginFile): Promise<void> {
    const place = join(this.options.folder, path);
    if ((await this.contentOf(place)) !== content) {
      await mkdir(dirname(place), { recursive: true });
      await writeFile(place, content, { mode });
    }
    await chmod(place, mode);
  }

  private async contentOf(path: string): Promise<string | null> {
    try {
      return await readFile(path, "utf8");
    } catch {
      return null;
    }
  }
}
