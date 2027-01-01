import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  AgentProviderService,
  PROJECT_SKILLS_FOLDER,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  RepoService,
  type StartRefAsk,
} from "@repo/core/modules/repo/repo.service";
import {
  CLAUDE_PLUGINS_PORT,
  type ClaudePluginsPort,
} from "@repo/core/modules/skill/adapters/claude-plugins/claude-plugins.port";
import {
  SKILL_DISK_PORT,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import { SkillCatalogDomainService } from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import { SkillLevelDomainService } from "@repo/core/modules/skill/domain/services/skill-level/skill-level.domain-service";
import type { FrozenSkillsPlugin } from "@repo/core/modules/skill/domain/skill/frozen-skill.catalog";
import type {
  ChangedSkills,
  FrozenSkill,
  FrozenSkills,
} from "@repo/core/modules/skill/domain/skill/skill-version.types";
import type {
  InstalledClaudePlugin,
  OfferedSkills,
  Skill,
  SkillFile,
  SkillLevel,
  ListedSkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";
import { AgentSkillService } from "@repo/core/modules/skill/services/agent-skill/agent-skill.service";
import { KeptSkillService } from "@repo/core/modules/skill/services/kept-skill/kept-skill.service";
import {
  type ChangedSkillsInput,
  SkillChangeService,
} from "@repo/core/modules/skill/services/skill-change/skill-change.service";
import {
  type ProjectSkillsInput,
  SKILL_FILE,
  SkillFilesService,
} from "@repo/core/modules/skill/services/skill-files/skill-files.service";
import {
  type FreezeSkillsInput,
  type OpenSkillsInput,
  type ReadVersionsInUse,
  SkillVersionService,
} from "@repo/core/modules/skill/services/skill-version/skill-version.service";

export type { FrozenSkillsPlugin, ProjectSkillsInput };

export type {
  ChangedSkills,
  FrozenSkill,
  FrozenSkills,
  SkillShelf,
  SkillVersion,
  UnreadSkill,
} from "@repo/core/modules/skill/domain/skill/skill-version.types";
export type {
  Skill,
  SkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";

export { SKILL_LEVELS } from "@repo/core/modules/skill/domain/skill/skill.types";

const NAMESPACE_SEPARATOR = ":";

export interface OfferedSkillsAsk {
  agent: string | null;
  repoId: string;
  start: StartRefAsk;
}

const NO_SKILL: OfferedSkills = {
  skills: [],
  outranked: [],
  folders: { project: [], personal: [] },
};

export interface SkillPlace {
  path: string;
  repoId: string;
}

@Injectable()
export class SkillService {
  public constructor(
    @Inject(SKILL_DISK_PORT) private readonly disk: SkillDiskPort,
    private readonly repos: RepoService,
    private readonly files: SkillFilesService,
    private readonly versions: SkillVersionService,
    private readonly changes: SkillChangeService,
    private readonly kept: KeptSkillService,
    private readonly catalog: SkillCatalogDomainService,
    private readonly levels: SkillLevelDomainService,
    @Inject(CLAUDE_PLUGINS_PORT)
    private readonly claudePlugins: ClaudePluginsPort,
    private readonly agents: AgentProviderService,
    private readonly agentSkills: AgentSkillService,
  ) {}

  public async levelOf(
    repoId: string | null,
    name: string,
  ): Promise<SkillLevel> {
    const root = repoId === null ? null : (await this.repos.get(repoId)).root;
    const [personal, project, installed, enabled] = await Promise.all([
      this.files.personal(),
      root === null ? Promise.resolve([]) : this.files.projectAtBase(root),
      this.installedPlugins(),
      root === null
        ? Promise.resolve(new Set<string>())
        : this.claudePlugins.enabled(root),
    ]);
    return this.levels.levelOf({
      name,
      personal: this.catalog.namesOf(personal),
      project: this.catalog.namesOf(project),
      installed,
      enabled,
    });
  }

  public async offeredBy({
    agent,
    repoId,
    start,
  }: OfferedSkillsAsk): Promise<OfferedSkills> {
    if (agent === null) {
      return this.list(repoId, start);
    }
    const source = this.agents.get(agent).sessions?.skills?.source ?? null;
    if (source === null) {
      return NO_SKILL;
    }
    if (source.from === "folders") {
      return this.list(repoId, start);
    }
    const { root } = await this.repos.get(repoId);
    return this.agentSkills.offered((folder) => source.list(folder), {
      root,
      start,
    });
  }

  public async list(
    repoId: string,
    start: StartRefAsk = { startRef: null, taskId: null },
  ): Promise<OfferedSkills> {
    const { root } = await this.repos.get(repoId);
    const ref = await this.repos.startRefOf({ root }, start);
    const [project, personal, personalFolder] = await Promise.all([
      this.files.projectAtStart({ root, ref }),
      this.files.personal({ early: true }),
      this.files.personalFolder({ early: true }),
    ]);
    const sources = { project, personal };
    return {
      skills: this.catalog.listed(sources),
      outranked: this.catalog.outranked(sources),
      folders: {
        project: [PROJECT_SKILLS_FOLDER],
        personal: [this.files.personalPlace(personalFolder)],
      },
    };
  }

  public async projectAt({
    root,
    commit,
  }: ProjectSkillsInput): Promise<Skill[]> {
    return this.catalog.listed({
      project: await this.files.project({ root, commit }),
      personal: [],
    });
  }

  public async fileOf(
    name: string,
    workTree: string | null,
  ): Promise<string | null> {
    const roots: Record<ListedSkillLevel, string | null> = {
      project: workTree === null ? null : join(workTree, PROJECT_SKILLS_FOLDER),
      personal: await this.files.personalFolder(),
    };
    const filesAt = async (root: string | null): Promise<SkillFile[]> =>
      root === null ? [] : this.disk.files(root);
    const [project, personal] = await Promise.all([
      filesAt(roots.project),
      filesAt(roots.personal),
    ]);
    const place = this.catalog.placeOf({ project, personal }, name);
    const root = place === null ? null : roots[place.source];
    return place === null || root === null
      ? ((await this.kept.find(name))?.file ?? null)
      : join(root, place.folder, SKILL_FILE);
  }

  public async keptPlugin(name: string): Promise<FrozenSkillsPlugin | null> {
    const kept = await this.kept.find(name);
    return kept === null ? null : { folder: kept.plugin, skills: [] };
  }

  public frozen(input: FreezeSkillsInput): Promise<FrozenSkills> {
    return this.versions.frozen(input);
  }

  public changedIn(input: ChangedSkillsInput): Promise<ChangedSkills> {
    return this.changes.changedIn(input);
  }

  public keepVersions(skills: readonly FrozenSkill[]): Promise<void> {
    return this.versions.keep(skills);
  }

  public openVersions(input: OpenSkillsInput): Promise<FrozenSkillsPlugin> {
    return this.versions.openPlugin(input);
  }

  public versionFile(plugin: FrozenSkillsPlugin, skill: string): string | null {
    return this.versions.fileIn(plugin, skill);
  }

  public closeVersions(id: string): Promise<void> {
    return this.versions.closePlugin(id);
  }

  public keepOpenVersions(ids: ReadonlySet<string>): Promise<void> {
    return this.versions.keepPlugins(ids);
  }

  public keepOnlyVersions(inUse: ReadVersionsInUse): Promise<void> {
    return this.versions.keepOnly(inUse);
  }

  public unique(skills: readonly Skill[]): Skill[] {
    const byName = new Map(skills.map((skill) => [skill.name, skill]));
    return [...byName.values()].toSorted((a, b) =>
      a.name.localeCompare(b.name, "en"),
    );
  }

  public async personal(): Promise<Skill[]> {
    return this.catalog.listed({
      project: [],
      personal: await this.files.personal({ early: true }),
    });
  }

  public async hasLeft(name: string, place: SkillPlace): Promise<boolean> {
    return (
      name.indexOf(NAMESPACE_SEPARATOR) > 0 && !(await this.isHere(name, place))
    );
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
      ) ||
      this.catalog.namesOf(await this.files.projectAtBase(root)).includes(name)
    );
  }

  private async installedPlugins(): Promise<readonly InstalledClaudePlugin[]> {
    return this.claudePlugins.installed(await this.files.configFolder());
  }
}
