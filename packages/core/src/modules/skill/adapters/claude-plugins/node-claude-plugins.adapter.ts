import { readdir, readFile } from "node:fs/promises";

import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { ClaudePluginsPort } from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.port";
import {
  enabledPluginsIn,
  installedPluginsIn,
  type PluginFilesReader,
} from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.schema";
import type { InstalledClaudePlugin } from "@repo/core/modules/skill/domain/skill/skill.types";

const NOT_THERE = new Set(["ENOENT", "ENOTDIR"]);

function codeOf(error: unknown): string | null {
  const code: unknown =
    error instanceof Error ? Reflect.get(error, "code") : null;
  return typeof code === "string" ? code : null;
}

export class NodeClaudePluginsAdapter
  implements ClaudePluginsPort, PluginFilesReader
{
  public constructor(private readonly logger: Pick<LoggerPort, "warn">) {}

  public installed(
    configFolder: string,
  ): Promise<readonly InstalledClaudePlugin[]> {
    return installedPluginsIn(configFolder, this);
  }

  public enabled(repoRoot: string): Promise<ReadonlySet<string>> {
    return enabledPluginsIn(repoRoot, this);
  }

  public async read(path: string): Promise<string | null> {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      this.warnUnlessMissing("plugin file unreadable", { path, error });
      return null;
    }
  }

  public async folders(path: string): Promise<string[]> {
    try {
      const entries = await readdir(path, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
        .map((entry) => entry.name);
    } catch (error) {
      this.warnUnlessMissing("plugin skills folder unreadable", {
        path,
        error,
      });
      return [];
    }
  }

  private warnUnlessMissing(
    message: string,
    { path, error }: { path: string; error: unknown },
  ): void {
    const code = codeOf(error);
    if (code === null || !NOT_THERE.has(code)) {
      this.logger.warn(message, { path, code });
    }
  }
}
