import { Injectable } from "@nestjs/common";
import type {
  InstalledClaudePlugin,
  SkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";

const NAMESPACE_SEPARATOR = ":";

export interface SkillLevelSources {
  name: string;
  personal: readonly string[];
  project: readonly string[];
  installed: readonly InstalledClaudePlugin[];
  enabled: ReadonlySet<string>;
}

type PluginFacts = Omit<SkillLevelSources, "name" | "personal" | "project">;

@Injectable()
export class SkillLevelDomainService {
  public levelOf({
    name,
    personal,
    project,
    ...plugins
  }: SkillLevelSources): SkillLevel {
    const separator = name.indexOf(NAMESPACE_SEPARATOR);
    if (separator !== -1) {
      return separator > 0
        ? this.pluginLevelOf(name.slice(0, separator), plugins)
        : "personal";
    }
    if (personal.includes(name)) {
      return "personal";
    }
    if (project.includes(name)) {
      return "project";
    }
    const offering = this.pluginsOffering(name, plugins.installed);
    const [only] = offering;
    return offering.size === 1 && only !== undefined
      ? this.pluginLevelOf(only, plugins)
      : "personal";
  }

  private pluginLevelOf(
    plugin: string,
    { installed, enabled }: PluginFacts,
  ): SkillLevel {
    return installed.some(
      ({ key, name }) => name === plugin && enabled.has(key),
    )
      ? "project"
      : "personal";
  }

  private pluginsOffering(
    skill: string,
    installed: readonly InstalledClaudePlugin[],
  ): Set<string> {
    return new Set(
      installed
        .filter((plugin) => plugin.skills.includes(skill))
        .map((plugin) => plugin.name),
    );
  }
}
