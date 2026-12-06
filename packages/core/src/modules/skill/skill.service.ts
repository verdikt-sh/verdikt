import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  SKILL_DISK_PORT,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import {
  type OrganisationSkillFiles,
  SkillCatalogDomainService,
} from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import type { Skill } from "@repo/core/modules/skill/domain/skill/skill.types";

export type { Skill } from "@repo/core/modules/skill/domain/skill/skill.types";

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
  ) {}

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
    return this.catalog.listed({
      project: await this.disk.files(join(root, CLAUDE_FOLDER, SKILLS_FOLDER)),
      personal: [],
      organisation: null,
    });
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

  private configFolder(): string {
    const configured =
      this.shellEnvironment.agentEnvironment({}).CLAUDE_CONFIG_DIR ?? null;
    return configured === null || configured === ""
      ? join(this.disk.home(), CLAUDE_FOLDER)
      : configured;
  }
}
