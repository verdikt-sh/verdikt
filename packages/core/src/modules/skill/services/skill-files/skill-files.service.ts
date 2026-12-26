import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import {
  RepoService,
  type RepoStartInput,
} from "@repo/core/modules/repo/repo.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  SKILL_DISK_PORT,
  SKILL_FILE_MAX_BYTES,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import type { OrganisationSkillFiles } from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import type { SkillFile } from "@repo/core/modules/skill/domain/skill/skill.types";

const CLAUDE_FOLDER = ".claude";

export const SKILLS_FOLDER = "skills";
export const SKILL_FILE = "SKILL.md";
export const PROJECT_SKILLS = `${CLAUDE_FOLDER}/${SKILLS_FOLDER}`;

export interface ProjectSkillsInput {
  root: string;
  commit: string | null;
}

function isSkillFile(path: string): boolean {
  const parts = path.split("/");
  return parts.length === 2 && parts[0] !== "" && parts[1] === SKILL_FILE;
}

@Injectable()
export class SkillFilesService {
  public constructor(
    @Inject(SKILL_DISK_PORT) private readonly disk: SkillDiskPort,
    private readonly repos: RepoService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly plugins: OrganisationPluginService,
  ) {}

  public async configFolder(): Promise<string> {
    await this.shellEnvironment.whenUsable();
    const configured =
      this.shellEnvironment.agentEnvironment({}).CLAUDE_CONFIG_DIR ?? null;
    return configured === null || configured === ""
      ? join(this.disk.home(), CLAUDE_FOLDER)
      : configured;
  }

  public async personalFolder(): Promise<string> {
    return join(await this.configFolder(), SKILLS_FOLDER);
  }

  public async organisationFolder(): Promise<{
    namespace: string;
    repository: string;
    folder: string;
  } | null> {
    const plugin = await this.plugins.currentFolder();
    return plugin === null
      ? null
      : {
          namespace: plugin.namespace,
          repository: plugin.repository,
          folder: join(plugin.path, SKILLS_FOLDER),
        };
  }

  public async personal(): Promise<SkillFile[]> {
    return this.disk.files(await this.personalFolder());
  }

  public async organisation(): Promise<OrganisationSkillFiles | null> {
    const plugin = await this.organisationFolder();
    return plugin === null
      ? null
      : {
          namespace: plugin.namespace,
          files: await this.disk.files(plugin.folder),
        };
  }

  public async project({
    root,
    commit,
  }: ProjectSkillsInput): Promise<SkillFile[]> {
    const atBase =
      commit === null
        ? null
        : await this.repos.baseFiles({
            root,
            commit,
            folder: PROJECT_SKILLS,
            keep: isSkillFile,
            maxBytes: SKILL_FILE_MAX_BYTES,
          });
    return atBase === null
      ? this.disk.files(join(root, PROJECT_SKILLS))
      : atBase.map(({ path, text }) => ({
          folder: path.slice(0, path.indexOf("/")),
          text,
        }));
  }

  public projectAtBase(root: string): Promise<SkillFile[]> {
    return this.projectAtStart({ root, ref: null });
  }

  public async projectAtStart({
    root,
    ref,
  }: RepoStartInput): Promise<SkillFile[]> {
    const base = await this.repos.startAt({ root, ref });
    return this.project({ root, commit: base?.commit ?? null });
  }
}
