import { dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  SKILL_DISK_PORT,
  SKILL_FILE_MAX_BYTES,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import {
  SKILL_STORE_PORT,
  type SkillStorePort,
} from "@repo/core/modules/skill/adapters/skill-store/skill-store.port";
import {
  SkillCatalogDomainService,
  type SkillSources,
} from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import { SkillVersionDomainService } from "@repo/core/modules/skill/domain/services/skill-version/skill-version.domain-service";
import {
  FROZEN_SKILLS_PLUGIN,
  type FrozenSkillsPlugin,
  frozenSkillFolderOf,
} from "@repo/core/modules/skill/domain/skill/frozen-skill.catalog";
import type {
  ChangedSkills,
  FrozenSkill,
  FrozenSkills,
  PlacedSkillFile,
  SkillFileChange,
  SkillFolderRead,
  SkillShelf,
  SkillVersion,
  UnreadSkill,
} from "@repo/core/modules/skill/domain/skill/skill-version.types";
import {
  PROJECT_SKILLS,
  SKILL_FILE,
  SKILLS_FOLDER,
  SkillFilesService,
} from "@repo/core/modules/skill/services/skill-files/skill-files.service";

const NOT_RUN_YET_MS = 24 * 60 * 60 * 1000;

const NO_SOURCES: SkillSources = {
  project: [],
  personal: [],
  organisation: null,
};

export interface FreezeSkillsInput {
  names: readonly string[];
  shelves: readonly SkillShelf[];
}

export interface ChangedSkillsInput {
  names: readonly string[];
  root: string;
  commit: string;
}

export interface OpenSkillsInput {
  id: string;
  skills: readonly SkillVersion[];
}

interface Listed {
  shelf: SkillShelf;
  sources: SkillSources;
}

interface Placed {
  shelf: SkillShelf;
  folder: string;
}

@Injectable()
export class SkillVersionService {
  public constructor(
    @Inject(SKILL_DISK_PORT) private readonly disk: SkillDiskPort,
    @Inject(SKILL_STORE_PORT) private readonly store: SkillStorePort,
    private readonly files: SkillFilesService,
    private readonly repos: RepoService,
    private readonly catalog: SkillCatalogDomainService,
    private readonly versions: SkillVersionDomainService,
    private readonly clock: ClockService,
  ) {}

  public async frozen({
    names,
    shelves,
  }: FreezeSkillsInput): Promise<FrozenSkills> {
    if (names.length === 0) {
      return { skills: [], unread: [] };
    }
    const listed = await Promise.all(
      shelves.map(async (shelf) => ({
        shelf,
        sources: await this.sourcesOf(shelf),
      })),
    );
    const read = await Promise.all(
      [...new Set(names)].map((skill) => this.frozenOne(skill, listed)),
    );
    return {
      skills: read.filter((one) => "digest" in one),
      unread: read.filter((one) => "reason" in one),
    };
  }

  public async changedIn({
    names,
    root,
    commit,
  }: ChangedSkillsInput): Promise<ChangedSkills> {
    if (names.length === 0) {
      return { changes: new Map(), folders: [] };
    }
    const [workingTree, base] = await Promise.all(
      [null, commit].map(async (at): Promise<Listed> => {
        const shelf: SkillShelf = { level: "project", root, commit: at };
        return { shelf, sources: await this.sourcesOf(shelf) };
      }),
    );
    const compared = await Promise.all(
      [...new Set(names)].map(async (skill) => {
        const [is, was] = await Promise.all(
          [workingTree, base].map(async (listed) => {
            const placed =
              listed === undefined ? null : this.placedOf(skill, [listed]);
            return placed === null ? null : this.folderOf(placed);
          }),
        );
        return { skill, ...this.comparedOf(is ?? null, was ?? null) };
      }),
    );
    const added = compared.flatMap(({ changes }) =>
      changes.filter(({ change }) => change === "new").map(({ path }) => path),
    );
    const ignored =
      added.length === 0
        ? null
        : await this.repos.ignoredFiles({ root, paths: added });
    return {
      changes: new Map(
        compared
          .map(({ skill, changes }): [string, SkillFileChange[]] => [
            skill,
            changes.filter(
              ({ path, change }) =>
                change !== "new" || ignored?.has(path) !== true,
            ),
          ])
          .filter(([, changes]) => changes.length > 0),
      ),
      folders: [
        ...new Set([
          PROJECT_SKILLS,
          ...compared.flatMap(({ folders }) => folders),
        ]),
      ],
    };
  }

  private comparedOf(
    is: SkillFolderRead | null,
    was: SkillFolderRead | null,
  ): { changes: SkillFileChange[]; folders: string[] } {
    const now = this.inRepoOf(is);
    const before = this.inRepoOf(was);
    const folders = [...now, ...before].map(({ source }) => dirname(source));
    return is?.kind === "files" && (was === null || was.kind === "files")
      ? { changes: this.versions.changesBetween(before, now), folders }
      : { changes: [], folders };
  }

  private inRepoOf(read: SkillFolderRead | null): PlacedSkillFile[] {
    return read?.kind === "files"
      ? read.files.filter(({ source }) => !source.startsWith("../"))
      : [];
  }

  public async keep(skills: readonly FrozenSkill[]): Promise<void> {
    await Promise.all(
      [...new Map(skills.map((one) => [one.digest, one])).values()].map(
        ({ digest, files }) => this.store.save({ digest, files }),
      ),
    );
  }

  public async openPlugin({
    id,
    skills,
  }: OpenSkillsInput): Promise<FrozenSkillsPlugin> {
    const folder = await this.store.openPlugin({
      id,
      name: FROZEN_SKILLS_PLUGIN,
      skills: skills.map(({ skill, digest }) => ({
        folder: frozenSkillFolderOf(skill),
        digest,
      })),
    });
    return { folder, skills: skills.map(({ skill }) => skill) };
  }

  public fileIn(plugin: FrozenSkillsPlugin, skill: string): string | null {
    return plugin.skills.includes(skill)
      ? join(
          plugin.folder,
          SKILLS_FOLDER,
          frozenSkillFolderOf(skill),
          SKILL_FILE,
        )
      : null;
  }

  public closePlugin(id: string): Promise<void> {
    return this.store.closePlugin(id);
  }

  public keepPlugins(ids: ReadonlySet<string>): Promise<void> {
    return this.store.keepPlugins(ids);
  }

  public keepOnly(digests: ReadonlySet<string>): Promise<void> {
    return this.store.keepVersions({
      digests,
      savedBefore: new Date(this.clock.now().getTime() - NOT_RUN_YET_MS),
    });
  }

  private async frozenOne(
    skill: string,
    listed: readonly Listed[],
  ): Promise<FrozenSkill | UnreadSkill> {
    const placed = this.placedOf(skill, listed);
    if (placed === null) {
      return { skill, reason: "missing" };
    }
    const read = await this.folderOf(placed);
    return read.kind === "files"
      ? {
          skill,
          level: placed.shelf.level,
          digest: this.versions.digestOf(read.files),
          files: read.files,
        }
      : { skill, reason: read.kind };
  }

  private placedOf(skill: string, listed: readonly Listed[]): Placed | null {
    for (const { shelf, sources } of listed) {
      const place = this.catalog.placeOf(sources, skill);
      if (place !== null) {
        return { shelf, folder: place.folder };
      }
    }
    return null;
  }

  private async sourcesOf(shelf: SkillShelf): Promise<SkillSources> {
    if (shelf.level === "personal") {
      return { ...NO_SOURCES, personal: await this.files.personal() };
    }
    return shelf.level === "organisation"
      ? { ...NO_SOURCES, organisation: await this.files.organisation() }
      : { ...NO_SOURCES, project: await this.files.project(shelf) };
  }

  private async folderOf({ shelf, folder }: Placed): Promise<SkillFolderRead> {
    if (shelf.level === "personal") {
      return this.disk.folder({
        path: join(await this.files.personalFolder(), folder),
        linksWithin: null,
      });
    }
    if (shelf.level === "organisation") {
      const plugin = await this.files.organisationFolder();
      return plugin === null
        ? { kind: "unreadable" }
        : this.disk.folder({
            path: join(plugin.folder, folder),
            linksWithin: plugin.folder,
          });
    }
    const { root, commit } = shelf;
    if (commit === null) {
      return this.disk.folder({
        path: join(root, PROJECT_SKILLS, folder),
        linksWithin: root,
      });
    }
    const inside = `${folder}/`;
    const read = await this.repos.baseFiles({
      root,
      commit,
      folder: PROJECT_SKILLS,
      keep: (path) => path.startsWith(inside),
      maxBytes: SKILL_FILE_MAX_BYTES,
    });
    return read === null
      ? { kind: "unreadable" }
      : this.versions.bounded(
          read.map(({ path, source, bytes, executable }) => ({
            path: path.slice(inside.length),
            source,
            bytes,
            executable,
          })),
        );
  }
}
