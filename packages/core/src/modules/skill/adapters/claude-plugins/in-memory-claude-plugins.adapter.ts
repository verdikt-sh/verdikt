import { sep } from "node:path";

import type { ClaudePluginsPort } from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.port";
import {
  enabledPluginsIn,
  installedPluginsIn,
  type PluginFilesReader,
} from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.schema";
import type { InstalledClaudePlugin } from "@repo/core/modules/skill/domain/skill/skill.types";

export class InMemoryClaudePluginsAdapter
  implements ClaudePluginsPort, PluginFilesReader
{
  private readonly files = new Map<string, string>();

  public put(path: string, text: string): void {
    this.files.set(path, text);
  }

  public installed(
    configFolder: string,
  ): Promise<readonly InstalledClaudePlugin[]> {
    return installedPluginsIn(configFolder, this);
  }

  public enabled(repoRoot: string): Promise<ReadonlySet<string>> {
    return enabledPluginsIn(repoRoot, this);
  }

  public read(path: string): Promise<string | null> {
    return Promise.resolve(this.files.get(path) ?? null);
  }

  public folders(path: string): Promise<string[]> {
    const prefix = `${path}${sep}`;
    const folders = new Set<string>();
    for (const file of this.files.keys()) {
      const [first, ...rest] = file.startsWith(prefix)
        ? file.slice(prefix.length).split(sep)
        : [];
      if (first !== undefined && rest.length > 0) {
        folders.add(first);
      }
    }
    return Promise.resolve([...folders]);
  }
}
