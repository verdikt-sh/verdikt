import type { InstalledClaudePlugin } from "@repo/core/modules/skill/domain/skill/skill.types";

export const CLAUDE_PLUGINS_PORT = Symbol("CLAUDE_PLUGINS_PORT");

export interface ClaudePluginsPort {
  installed(configFolder: string): Promise<readonly InstalledClaudePlugin[]>;
  enabled(repoRoot: string): Promise<ReadonlySet<string>>;
}
