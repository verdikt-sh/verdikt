import { AgentPluginFilesMapper } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin-files.mapper";
import {
  AGENT_COMMAND_PATH,
  SESSION_COMMAND_FOLDER,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.constants";
import type {
  AgentPluginPort,
  WrittenAgentPlugin,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";

export interface FakeAgentPluginFolder {
  files: Map<string, string>;
  written: Set<string>;
}

export interface FakeAgentPluginOptions {
  folder: string;
  executable: string | null;
  client: string | null;
  kept?: FakeAgentPluginFolder;
}

export class FakeAgentPluginAdapter implements AgentPluginPort {
  public readonly kept: FakeAgentPluginFolder;
  private readonly files = new AgentPluginFilesMapper();
  private ensured = false;

  public constructor(private readonly options: FakeAgentPluginOptions) {
    this.kept = options.kept ?? { files: new Map(), written: new Set() };
  }

  public ensure(): Promise<WrittenAgentPlugin | null> {
    const { folder, executable, client } = this.options;
    if (executable === null) {
      return Promise.resolve(null);
    }
    if (!this.ensured) {
      for (const { path, content } of this.files.filesOf({
        folder,
        executable,
        client,
      })) {
        if (this.kept.files.get(path) !== content) {
          this.kept.files.set(path, content);
          this.kept.written.add(path);
        }
      }
      this.ensured = true;
    }
    return Promise.resolve({
      folder,
      command: `${folder}/${AGENT_COMMAND_PATH}`,
      commandFolder:
        client === null ? null : `${folder}/${SESSION_COMMAND_FOLDER}`,
    });
  }
}
