import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  AGENT_PLUGIN_FOLDER_MODE,
  type AgentPluginFile,
  agentPluginFilesOf,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.constants";
import type { AgentPluginPort } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";

export interface FileAgentPluginOptions {
  folder: string;
  executable: string | null;
}

async function contentOf(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

export class FileAgentPluginAdapter implements AgentPluginPort {
  private ensured: Promise<string | null> | null = null;

  public constructor(private readonly options: FileAgentPluginOptions) {}

  public ensure(): Promise<string | null> {
    this.ensured ??= this.written().catch((error: unknown) => {
      this.ensured = null;
      throw error;
    });
    return this.ensured;
  }

  private async written(): Promise<string | null> {
    const { folder, executable } = this.options;
    if (executable === null) {
      return null;
    }
    await mkdir(folder, { recursive: true, mode: AGENT_PLUGIN_FOLDER_MODE });
    await chmod(folder, AGENT_PLUGIN_FOLDER_MODE);
    for (const file of agentPluginFilesOf({ folder, executable })) {
      await this.kept(file);
    }
    return folder;
  }

  private async kept({ path, content, mode }: AgentPluginFile): Promise<void> {
    const place = join(this.options.folder, path);
    if ((await contentOf(place)) !== content) {
      await mkdir(dirname(place), { recursive: true });
      await writeFile(place, content, { mode });
    }
    await chmod(place, mode);
  }
}
