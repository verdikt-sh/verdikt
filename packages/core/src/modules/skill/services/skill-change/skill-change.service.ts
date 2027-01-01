import { dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { PROJECT_SKILLS_FOLDER } from "@repo/core/modules/agent-provider/agent-provider.service";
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
  SkillDifferences,
  SkillFileChange,
  SkillFolderRead,
} from "@repo/core/modules/skill/domain/skill/skill-version.types";
import {
  SKILL_FILE,
  SkillFilesService,
} from "@repo/core/modules/skill/services/skill-files/skill-files.service";

export interface ChangedSkillsInput {
  names: readonly string[];
  root: string;
  commit: string;
}

interface RepoAt {
  root: string;
  commit: string;
}

type IgnoredPaths = () => Promise<ReadonlySet<string> | null>;

interface SkillPlaces {
  skill: string;
  folder: string | null;
  found: boolean;
  before: PlacedSkillFile[] | null;
}

interface Compared {
  skill: string;
  differences: SkillDifferences;
  linked: ReadonlySet<string>;
  ownFolders: ReadonlySet<string>;
  folders: string[];
}

const NO_DIFFERENCES: SkillDifferences = { added: [], gone: [], edited: [] };

function isUnder(path: string, folders: ReadonlySet<string>): boolean {
  return [...folders].some(
    (folder) =>
      folder === path || (folder.endsWith("/") && path.startsWith(folder)),
  );
}

function folderOf({ source, path }: PlacedSkillFile): string {
  return source.slice(0, -path.length - 1);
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
    const at = { root, commit };
    const before = await this.baseFoldersOf(
      at,
      new Set(called.flatMap((skill) => atBase?.get(skill) ?? [])),
    );
    const places = called.map((skill): SkillPlaces => {
      const there = atBase?.get(skill);
      const here = inWorkingTree?.get(skill);
      return {
        skill,
        folder: here ?? there ?? null,
        found: here !== undefined,
        before: there === undefined ? [] : (before?.get(there) ?? null),
      };
    });
    let asked: Promise<ReadonlySet<string> | null> | null = null;
    const ignored = () => (asked ??= this.ignoredIn(root, places));
    const compared = await Promise.all(
      places.map((place) => this.comparedOf({ root, ignored }, place)),
    );
    return {
      changes: await this.changesOf(at, compared),
      folders: [
        ...new Set([
          PROJECT_SKILLS_FOLDER,
          ...compared.flatMap(({ folders }) => folders),
        ]),
      ],
    };
  }

  private async baseFoldersOf(
    at: RepoAt,
    folders: ReadonlySet<string>,
  ): Promise<ReadonlyMap<string, PlacedSkillFile[]> | null> {
    const read = await this.repos.baseFiles({
      ...at,
      folder: PROJECT_SKILLS_FOLDER,
      keep: (path) => folders.has(path.slice(0, path.indexOf("/"))),
      maxBytes: 0,
    });
    if (read === null) {
      return null;
    }
    const byFolder = Map.groupBy(read, ({ path }) =>
      path.slice(0, path.indexOf("/")),
    );
    return new Map(
      [...byFolder].map(([folder, files]) => {
        const placed = files.map(({ path, source, bytes, executable }) => ({
          path: path.slice(folder.length + 1),
          source,
          linked: true,
          bytes,
          executable,
        }));
        const top = placed.find(({ path }) => path === SKILL_FILE);
        return [
          folder,
          top === undefined
            ? placed
            : placed.map((file) => ({
                ...file,
                linked: folderOf(file) !== folderOf(top),
              })),
        ];
      }),
    );
  }

  private async ignoredIn(
    root: string,
    places: readonly SkillPlaces[],
  ): Promise<ReadonlySet<string> | null> {
    const folders = await Promise.all(
      places
        .map(({ folder }) => folder)
        .filter((folder) => folder !== null)
        .map((folder) =>
          this.disk.sourceOf({
            root,
            path: `${PROJECT_SKILLS_FOLDER}/${folder}`,
          }),
        ),
    );
    const linked = places.flatMap(({ before }) =>
      (before ?? [])
        .filter((file) => file.linked)
        .map(({ source }) => dirname(source)),
    );
    return this.repos.ignoredPaths({
      root,
      paths: [
        ...new Set([...folders.filter((folder) => folder !== null), ...linked]),
      ],
    });
  }

  private async comparedOf(
    { root, ignored }: { root: string; ignored: IgnoredPaths },
    { skill, folder, found, before }: SkillPlaces,
  ): Promise<Compared> {
    const known = (before ?? []).map(({ source }) => source);
    const none = {
      skill,
      differences: NO_DIFFERENCES,
      linked: new Set<string>(),
      ownFolders: new Set<string>(),
      folders: known.map((source) => dirname(source)),
    };
    if (folder === null) {
      return none;
    }
    const now = await this.folderOnDisk({
      root,
      path: join(root, PROJECT_SKILLS_FOLDER, folder),
      known,
      ignored,
    });
    if (now.kind !== "files" && found) {
      return none;
    }
    const files = await this.namedAsHeld(
      { root, known },
      (now.kind === "files" ? now.files : []).filter(
        ({ source }) => !source.startsWith("../"),
      ),
    );
    const folders = [
      ...none.folders,
      ...files.map(({ source }) => dirname(source)),
    ];
    const there = before === null ? null : this.versions.bounded(before);
    if (there?.kind !== "files") {
      return { ...none, folders };
    }
    const differences = this.versions.differencesBetween(there.files, files);
    const stillThere = await Promise.all(
      differences.gone.map((path) => this.disk.mayHoldFile({ root, path })),
    );
    return {
      skill,
      linked: new Set(
        [...there.files, ...files]
          .filter((file) => file.linked)
          .map(({ source }) => source),
      ),
      differences: {
        ...differences,
        gone: differences.gone.filter((_, at) => stillThere[at] !== true),
      },
      ownFolders: new Set([
        `${PROJECT_SKILLS_FOLDER}/${folder}`,
        ...there.files
          .filter(({ path }) => path === SKILL_FILE)
          .map((file) => folderOf(file)),
      ]),
      folders,
    };
  }

  private async folderOnDisk({
    root,
    path,
    known,
    ignored,
  }: {
    root: string;
    path: string;
    known: readonly string[];
    ignored: IgnoredPaths;
  }): Promise<SkillFolderRead> {
    const read = (leavesOutUnheld: (at: string) => boolean) =>
      this.disk.folder({
        path,
        linksWithin: root,
        leavesOut: (source, kind) => {
          const at = kind === "folder" ? `${source}/` : source;
          return (
            !known.some((held) => held === source || held.startsWith(at)) &&
            leavesOutUnheld(at)
          );
        },
      });
    const unheld = new Set<string>();
    const held = await read((at) => {
      unheld.add(at);
      return true;
    });
    if (unheld.size === 0) {
      return held;
    }
    const left = await ignored();
    return read((at) => left === null || isUnder(at, left));
  }

  private async namedAsHeld(
    { root, known }: { root: string; known: readonly string[] },
    files: readonly PlacedSkillFile[],
  ): Promise<PlacedSkillFile[]> {
    const held = new Set(known);
    const heldAs = new Map(
      known.map((source) => [source.normalize("NFC"), source]),
    );
    return Promise.all(
      files.map(async (file) => {
        const source = heldAs.get(file.source.normalize("NFC"));
        return source !== undefined &&
          !held.has(file.source) &&
          (await this.disk.mayHoldFile({ root, path: source }))
          ? { ...file, source }
          : file;
      }),
    );
  }

  private async changesOf(
    at: RepoAt,
    compared: readonly Compared[],
  ): Promise<ReadonlyMap<string, SkillFileChange[]>> {
    const added = await this.addedIn(
      at,
      compared.flatMap(({ differences }) =>
        differences.added.map(({ source }) => source),
      ),
    );
    const paths = [
      ...compared.flatMap(({ differences }) => differences.edited),
      ...[...added]
        .filter(([, change]) => change === "changed")
        .map(([path]) => path),
    ];
    const edited =
      paths.length === 0
        ? null
        : await this.repos.changedFiles({ ...at, paths });
    return new Map(
      compared
        .map(
          ({
            skill,
            differences,
            linked,
            ownFolders,
          }): [string, SkillFileChange[]] => [
            skill,
            [
              ...differences.added.flatMap((file): SkillFileChange[] => {
                const change = added.get(file.source);
                return change === undefined
                  ? []
                  : [
                      {
                        path: file.source,
                        change,
                        discarded:
                          !file.linked && ownFolders.has(folderOf(file)),
                      },
                    ];
              }),
              ...differences.gone.map((path): SkillFileChange => ({
                path,
                change: "deleted",
                discarded: !linked.has(path),
              })),
              ...differences.edited.map((path): SkillFileChange => ({
                path,
                change: "changed",
                discarded: !linked.has(path),
              })),
            ]
              .filter(
                ({ path, change }) =>
                  change !== "changed" || edited?.has(path) !== false,
              )
              .toSorted((a, b) => a.path.localeCompare(b.path, "en")),
          ],
        )
        .filter(([, changes]) => changes.length > 0),
    );
  }

  private async addedIn(
    at: RepoAt,
    paths: readonly string[],
  ): Promise<ReadonlyMap<string, "new" | "changed">> {
    const held =
      paths.length === 0
        ? null
        : await this.repos.heldFiles({ root: at.root, paths });
    const read = await Promise.all(
      [...(held ?? [])].map(async (path) => ({
        path,
        blob: await this.repos.baseFile({ ...at, path, maxBytes: 0 }),
      })),
    );
    return new Map(
      read
        .filter(({ blob }) => blob?.mode !== "unread")
        .map(({ path, blob }) => [path, blob === null ? "new" : "changed"]),
    );
  }
}
