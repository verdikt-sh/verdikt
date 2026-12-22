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
  SKILL_FILE_MAX_BYTES,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import {
  type OrganisationSkillFiles,
  SkillCatalogDomainService,
  type SkillSource,
} from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import { SkillLevelDomainService } from "@repo/core/modules/skill/domain/services/skill-level/skill-level.domain-service";
import type {
  InstalledClaudePlugin,
  OrganisationPluginFacts,
  Skill,
  SkillFile,
  SkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";

export type {
  Skill,
  SkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";

export { SKILL_LEVELS } from "@repo/core/modules/skill/domain/skill/skill.types";

const CLAUDE_FOLDER = ".claude";
const SKILLS_FOLDER = "skills";
const SKILL_FILE = "SKILL.md";
const NAMESPACE_SEPARATOR = ":";
const PROJECT_SKILLS = `${CLAUDE_FOLDER}/${SKILLS_FOLDER}`;

export interface ProjectSkillsInput {
  root: string;
  commit: string | null;
}

export interface SkillPlace {
  path: string;
  repoId: string;
}

export type SkillLeaving = "plugin" | "skill";

function isSkillFile(path: string): boolean {
  const parts = path.split("/");
  return parts.length === 2 && parts[0] !== "" && parts[1] === SKILL_FILE;
}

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
        root === null ? Promise.resolve([]) : this.projectAtBase(root),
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
      this.projectFilesAtBase(root),
      this.disk.files(join(this.configFolder(), SKILLS_FOLDER)),
      this.organisationFiles(),
    ]);
    return this.catalog.listed({ project, personal, organisation });
  }

  public async projectAt({
    root,
    commit,
  }: ProjectSkillsInput): Promise<Skill[]> {
    return this.catalog.listed({
      project: await this.projectFiles({ root, commit }),
      personal: [],
      organisation: null,
    });
  }

  public async fileOf(
    name: string,
    workTree: string | null,
  ): Promise<string | null> {
    await this.shellEnvironment.whenUsable();
    const plugin = await this.plugins.currentFolder();
    const roots: Record<SkillSource, string | null> = {
      project:
        workTree === null ? null : join(workTree, CLAUDE_FOLDER, SKILLS_FOLDER),
      personal: join(this.configFolder(), SKILLS_FOLDER),
      organisation: plugin === null ? null : join(plugin.path, SKILLS_FOLDER),
    };
    const filesAt = async (root: string | null): Promise<SkillFile[]> =>
      root === null ? [] : this.disk.files(root);
    const [project, personal, organisation] = await Promise.all([
      filesAt(roots.project),
      filesAt(roots.personal),
      filesAt(roots.organisation),
    ]);
    const place = this.catalog.placeOf(
      {
        project,
        personal,
        organisation:
          plugin === null
            ? null
            : { namespace: plugin.namespace, files: organisation },
      },
      name,
    );
    const root = place === null ? null : roots[place.source];
    return place === null || root === null
      ? null
      : join(root, place.folder, SKILL_FILE);
  }

  public unique(skills: readonly Skill[]): Skill[] {
    const byName = new Map(skills.map((skill) => [skill.name, skill]));
    return [...byName.values()].toSorted((a, b) =>
      a.name.localeCompare(b.name, "en"),
    );
  }

  public async personal(): Promise<Skill[]> {
    await this.shellEnvironment.whenUsable();
    return this.catalog.listed({
      project: [],
      personal: await this.disk.files(join(this.configFolder(), SKILLS_FOLDER)),
      organisation: null,
    });
  }

  public async leavingOf(
    name: string,
    place: SkillPlace,
  ): Promise<SkillLeaving | null> {
    const separator = name.indexOf(NAMESPACE_SEPARATOR);
    if (separator < 1 || (await this.isHere(name, place))) {
      return null;
    }
    const plugin = await this.plugins.currentFolder();
    return plugin?.namespace === name.slice(0, separator) ? "skill" : "plugin";
  }

  private async isHere(
    name: string,
    { path, repoId }: SkillPlace,
  ): Promise<boolean> {
    if ((await this.fileOf(name, path)) !== null) {
      return true;
    }
    const [plugin, ...skill] = name.split(NAMESPACE_SEPARATOR);
    const [installed, { root }] = await Promise.all([
      this.installedPlugins(),
      this.repos.get(repoId),
    ]);
    return (
      installed.some(
        (candidate) =>
          candidate.name === plugin &&
          candidate.skills.includes(skill.join(NAMESPACE_SEPARATOR)),
      ) || (await this.projectAtBase(root)).some((each) => each.name === name)
    );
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

  private async projectAtBase(root: string): Promise<Skill[]> {
    const base = await this.repos.base({ root });
    return this.projectAt({ root, commit: base?.commit ?? null });
  }

  private async projectFilesAtBase(root: string): Promise<SkillFile[]> {
    const base = await this.repos.base({ root });
    return this.projectFiles({ root, commit: base?.commit ?? null });
  }

  private async projectFiles({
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
    if (atBase === null) {
      return this.disk.files(join(root, CLAUDE_FOLDER, SKILLS_FOLDER));
    }
    return atBase.map(({ path, text }) => ({
      folder: path.slice(0, path.indexOf("/")),
      text,
    }));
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
