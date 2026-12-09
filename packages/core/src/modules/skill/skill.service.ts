import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  CLAUDE_PLUGINS_PORT,
  type ClaudePluginsPort,
} from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.port";
import {
  SKILL_DISK_PORT,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import {
  type OrganisationSkillFiles,
  SkillCatalogDomainService,
} from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import { SkillLevelDomainService } from "@repo/core/modules/skill/domain/services/skill-level/skill-level.domain-service";
import type {
  InstalledClaudePlugin,
  OrganisationPluginFacts,
  Skill,
  SkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";

export type {
  Skill,
  SkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";

export { SKILL_LEVELS } from "@repo/core/modules/skill/domain/skill/skill.types";

const CLAUDE_FOLDER = ".claude";
const SKILLS_FOLDER = "skills";

@Injectable()
export class SkillService {
  public constructor(
    @Inject(SKILL_DISK_PORT) private readonly disk: SkillDiskPort,
    private readonly repos: RepoService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly catalog: SkillCatalogDomainService,
    private readonly plugins: OrganisationPluginService,
    private readonly levels: SkillLevelDomainService,
    @Inject(CLAUDE_PLUGINS_PORT)
    private readonly claudePlugins: ClaudePluginsPort,
  ) {}

  public async levelOf(
    repoId: string | null,
    name: string,
  ): Promise<SkillLevel> {
    const root = repoId === null ? null : (await this.repos.get(repoId)).root;
    const [personal, project, organisation, installed, enabled] =
      await Promise.all([
        this.personal(),
        root === null ? Promise.resolve([]) : this.projectAt(root),
        this.organisationFacts(),
        this.installedPlugins(),
        root === null
          ? Promise.resolve(new Set<string>())
          : this.claudePlugins.enabled(root),
      ]);
    return this.levels.levelOf({
      name,
      personal: personal.map((skill) => skill.name),
      project: project.map((skill) => skill.name),
      organisation,
      installed,
      enabled,
    });
  }

  public async list(repoId: string): Promise<Skill[]> {
    const { root } = await this.repos.get(repoId);
    await this.shellEnvironment.whenUsable();
    const [project, personal, organisation] = await Promise.all([
      this.disk.files(join(root, CLAUDE_FOLDER, SKILLS_FOLDER)),
      this.disk.files(join(this.configFolder(), SKILLS_FOLDER)),
      this.organisationFiles(),
    ]);
    return this.catalog.listed({ project, personal, organisation });
  }

  public async project(repoId: string): Promise<Skill[]> {
    const { root } = await this.repos.get(repoId);
    return this.projectAt(root);
  }

  public async personal(): Promise<Skill[]> {
    await this.shellEnvironment.whenUsable();
    return this.catalog.listed({
      project: [],
      personal: await this.disk.files(join(this.configFolder(), SKILLS_FOLDER)),
      organisation: null,
    });
  }

  public async organisation(): Promise<Skill[]> {
    return this.catalog.listed({
      project: [],
      personal: [],
      organisation: await this.organisationFiles(),
    });
  }

  private async organisationFiles(): Promise<OrganisationSkillFiles | null> {
    const plugin = await this.plugins.currentFolder();
    return plugin === null
      ? null
      : {
          namespace: plugin.namespace,
          files: await this.disk.files(join(plugin.path, SKILLS_FOLDER)),
        };
  }

  private async projectAt(root: string): Promise<Skill[]> {
    return this.catalog.listed({
      project: await this.disk.files(join(root, CLAUDE_FOLDER, SKILLS_FOLDER)),
      personal: [],
      organisation: null,
    });
  }

  private async organisationFacts(): Promise<OrganisationPluginFacts | null> {
    const plugin = await this.plugins.currentFolder();
    if (plugin === null) {
      return null;
    }
    const skills = this.catalog.listed({
      project: await this.disk.files(join(plugin.path, SKILLS_FOLDER)),
      personal: [],
      organisation: null,
    });
    return {
      namespace: plugin.namespace,
      repository: plugin.repository,
      skills: skills.map((skill) => skill.name),
    };
  }

  private async installedPlugins(): Promise<readonly InstalledClaudePlugin[]> {
    await this.shellEnvironment.whenUsable();
    return this.claudePlugins.installed(this.configFolder());
  }

  private configFolder(): string {
    const configured =
      this.shellEnvironment.agentEnvironment({}).CLAUDE_CONFIG_DIR ?? null;
    return configured === null || configured === ""
      ? join(this.disk.home(), CLAUDE_FOLDER)
      : configured;
  }
}
