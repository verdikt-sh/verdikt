import { dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  SKILL_DISK_PORT,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import { SkillCatalogDomainService } from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import { SkillVersionDomainService } from "@repo/core/modules/skill/domain/services/skill-version/skill-version.domain-service";
import type {
  ChangedSkills,
  PlacedSkillFile,
  SkillFileChange,
  SkillFolderRead,
} from "@repo/core/modules/skill/domain/skill/skill-version.types";
import {
  PROJECT_SKILLS,
  SkillFilesService,
} from "@repo/core/modules/skill/services/skill-files/skill-files.service";

export interface ChangedSkillsInput {
  names: readonly string[];
  root: string;
  commit: string;
}

interface Compared {
  skill: string;
  changes: SkillFileChange[];
  folders: string[];
}

@Injectable()
export class SkillChangeService {
  public constructor(
    @Inject(SKILL_DISK_PORT) private readonly disk: SkillDiskPort,
    private readonly files: SkillFilesService,
    private readonly repos: RepoService,
    private readonly catalog: SkillCatalogDomainService,
    private readonly versions: SkillVersionDomainService,
  ) {}

  public async changedIn({
    names,
    root,
    commit,
  }: ChangedSkillsInput): Promise<ChangedSkills> {
    if (names.length === 0) {
      return { changes: new Map(), folders: [] };
    }
    const called = [...new Set(names)];
    const [inWorkingTree, atBase] = await Promise.all(
      [null, commit].map(async (at) =>
        this.catalog.projectFolders(
          await this.files.project({ root, commit: at }),
        ),
      ),
    );
    const before = await this.baseFoldersOf(
      { root, commit },
      new Set(called.flatMap((skill) => atBase?.get(skill) ?? [])),
    );
    const compared = await Promise.all(
      called.map(async (skill): Promise<Compared> => {
        const here = inWorkingTree?.get(skill);
        const there = atBase?.get(skill);
        const now =
          here === undefined
            ? null
            : await this.disk.folder({
                path: join(root, PROJECT_SKILLS, here),
                linksWithin: root,
              });
        return this.comparedOf(skill, {
          now,
          before: there === undefined ? [] : (before?.get(there) ?? null),
        });
      }),
    );
    return {
      changes: await this.withoutIgnored(root, compared),
      folders: [
        ...new Set([
          PROJECT_SKILLS,
          ...compared.flatMap(({ folders }) => folders),
        ]),
      ],
    };
  }

  private async baseFoldersOf(
    at: { root: string; commit: string },
    folders: ReadonlySet<string>,
  ): Promise<ReadonlyMap<string, PlacedSkillFile[]> | null> {
    const read = await this.repos.baseFiles({
      ...at,
      folder: PROJECT_SKILLS,
      keep: (path) => folders.has(path.slice(0, path.indexOf("/"))),
      maxBytes: 0,
    });
    return (
      read &&
      Map.groupBy(
        read.map(({ path, source, bytes, executable }) => ({
          path,
          source,
          bytes,
          executable,
        })),
        ({ path }) => path.slice(0, path.indexOf("/")),
      )
    );
  }

  private comparedOf(
    skill: string,
    {
      now,
      before,
    }: { now: SkillFolderRead | null; before: PlacedSkillFile[] | null },
  ): Compared {
    const here =
      now?.kind === "files"
        ? now.files.filter(({ source }) => !source.startsWith("../"))
        : [];
    const inFolder = (before ?? []).map((file) => ({
      ...file,
      path: file.path.slice(file.path.indexOf("/") + 1),
    }));
    const there = this.versions.bounded(inFolder);
    return {
      skill,
      changes:
        now?.kind === "files" && before !== null && there.kind === "files"
          ? this.versions.changesBetween(there.files, here)
          : [],
      folders: [...here, ...inFolder].map(({ source }) => dirname(source)),
    };
  }

  private async withoutIgnored(
    root: string,
    compared: readonly Compared[],
  ): Promise<ReadonlyMap<string, SkillFileChange[]>> {
    const added = compared.flatMap(({ changes }) =>
      changes.filter(({ change }) => change === "new").map(({ path }) => path),
    );
    const ignored =
      added.length === 0
        ? null
        : await this.repos.ignoredFiles({ root, paths: added });
    return new Map(
      compared
        .map(({ skill, changes }): [string, SkillFileChange[]] => [
          skill,
          changes.filter(
            ({ path, change }) =>
              change !== "new" || ignored?.has(path) !== true,
          ),
        ])
        .filter(([, changes]) => changes.length > 0),
    );
  }
}
