import { agentPluginFilesOf } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.constants";
import type { AgentPluginPort } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";

export interface FakeAgentPluginFolder {
  files: Map<string, string>;
  written: Set<string>;
}

export interface FakeAgentPluginOptions {
  folder: string;
  executable: string | null;
  kept?: FakeAgentPluginFolder;
}

export class FakeAgentPluginAdapter implements AgentPluginPort {
  public readonly kept: FakeAgentPluginFolder;
  private ensured = false;

  public constructor(private readonly options: FakeAgentPluginOptions) {
    this.kept = options.kept ?? { files: new Map(), written: new Set() };
  }

  public ensure(): Promise<string | null> {
    const { folder, executable } = this.options;
    if (executable === null) {
      return Promise.resolve(null);
    }
    if (!this.ensured) {
      for (const { path, content } of agentPluginFilesOf({
        folder,
        executable,
      })) {
        if (this.kept.files.get(path) !== content) {
          this.kept.files.set(path, content);
          this.kept.written.add(path);
        }
      }
      this.ensured = true;
    }
    return Promise.resolve(folder);
  }
}
