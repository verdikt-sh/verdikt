import { Injectable } from "@nestjs/common";
import type {
  InstalledClaudePlugin,
  OrganisationPluginFacts,
  SkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";

const NAMESPACE_SEPARATOR = ":";

export interface SkillLevelSources {
  name: string;
  personal: readonly string[];
  project: readonly string[];
  organisation: OrganisationPluginFacts | null;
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
    const offering = this.pluginsOffering(name, plugins);
    const [only] = offering;
    return offering.size === 1 && only !== undefined
      ? this.pluginLevelOf(only, plugins)
      : "personal";
  }

  private pluginLevelOf(
    plugin: string,
    { organisation, installed, enabled }: PluginFacts,
  ): SkillLevel {
    if (plugin === organisation?.namespace) {
      return "organisation";
    }
    const named = installed.filter((candidate) => candidate.name === plugin);
    const repository = organisation?.repository.toLowerCase() ?? null;
    if (
      named.some(
        ({ githubRepository }) =>
          githubRepository?.toLowerCase() === repository,
      )
    ) {
      return "organisation";
    }
    return named.some(({ key }) => enabled.has(key)) ? "project" : "personal";
  }

  private pluginsOffering(
    skill: string,
    { organisation, installed }: PluginFacts,
  ): Set<string> {
    const offering = new Set(
      installed
        .filter((plugin) => plugin.skills.includes(skill))
        .map((plugin) => plugin.name),
    );
    if (organisation?.skills.includes(skill) === true) {
      offering.add(organisation.namespace);
    }
    return offering;
  }
}
