import { basename, dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import {
  isProtectedName,
  NAMES_THAT_PROTECT,
} from "@repo/core/libs/fs/protected-names";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  DeviceStorageService,
  type MatchingInput,
  type PathSearch,
} from "@repo/core/modules/device-storage/device-storage.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type FileSetAside,
  type IgnoredFile,
  type IgnoredFilesDiskPort,
  type IgnoredFilesFound,
  IGNORED_FILES_DISK_PORT,
  type PathMatch,
} from "@repo/core/modules/worktree/adapters/ignored-files-disk/ignored-files-disk.port";
import {
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { IgnoredSearchDomainService } from "@repo/core/modules/worktree/domain/services/ignored-search/ignored-search.domain-service";
import { WorktreePathDomainService } from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import { WorktreeRemovalDomainService } from "@repo/core/modules/worktree/domain/services/worktree-removal/worktree-removal.domain-service";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";

const REMOVED_AT_ONCE = 16;

const LEFT_ASIDE_MS = 3_600_000;

export interface IgnoredMatches {
  files: IgnoredFile[];
  notIgnored: number;
}

export interface RemoveIgnoredInput {
  taskId: string;
  matches: PathMatch;
  isAsked: () => Promise<boolean>;
}

export interface RemovePathInput extends Pick<
  RemoveIgnoredInput,
  "taskId" | "isAsked"
> {
  path: string;
}

export interface IgnoredRemoved {
  bytes: number;
  count: number;
}

interface BatchInput extends Pick<RemoveIgnoredInput, "taskId" | "isAsked"> {
  worktree: string;
  paths: readonly string[];
}

interface NamedInput {
  worktree: string;
  ignored: readonly string[];
  searches: readonly PathSearch[];
}

interface FoundByNameInput extends NamedInput {
  sizes: ReadonlyMap<string, number>;
}

@Injectable()
export class WorktreeIgnoredService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    @Inject(IGNORED_FILES_DISK_PORT)
    private readonly ignored: IgnoredFilesDiskPort,
    private readonly git: GitService,
    private readonly guard: WorktreeRemovalDomainService,
    private readonly paths: WorktreePathDomainService,
    private readonly searches: IgnoredSearchDomainService,
    private readonly storage: DeviceStorageService,
    private readonly line: WorktreeLineService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async matching({
    taskId,
    searches,
    sizes,
    isHeldInside,
  }: MatchingInput): Promise<ReadonlyMap<string, IgnoredMatches> | null> {
    const worktree = await this.provenOwn(taskId);
    if (worktree === null) {
      return null;
    }
    const ignored = await this.git.ignoredFiles(worktree);
    const seen = await this.git.seenFiles(worktree);
    if (ignored === null || seen === null) {
      return null;
    }
    const found = isHeldInside
      ? await inBatches(searches, {
          size: 1,
          map: ({ matches }) =>
            this.ignored.find({ worktree, ignored, matches }),
        })
      : await this.foundByName({ worktree, ignored, searches, sizes });
    return new Map(
      searches.map(({ pattern, matches }, index) => {
        const { files = [], held = [] } = found[index] ?? {};
        const notIgnored = new Set([...this.topmost(seen, matches), ...held]);
        return [pattern, { files, notIgnored: notIgnored.size }];
      }),
    );
  }

  public remove(input: RemoveIgnoredInput): Promise<IgnoredRemoved> {
    return this.removeAmong(input, () => true);
  }

  public async removePath({
    taskId,
    path,
    isAsked,
  }: RemovePathInput): Promise<boolean> {
    const isPath = (listed: string) => listed.replace(/\/$/u, "") === path;
    const { count } = await this.removeAmong(
      { taskId, isAsked, matches: isPath },
      isPath,
    );
    return count > 0;
  }

  public async documentSizes(
    taskId: string,
    names: readonly string[],
  ): Promise<IgnoredFile[]> {
    const row = await this.worktrees.getById(taskId);
    if (row?.ownsFolder() !== true) {
      return [];
    }
    const { path: worktree } = row;
    const folder = this.paths.taskFolder(basename(worktree));
    return this.ignored.sizesOf({
      worktree,
      paths: names.map((name) => `${folder}/${name}`),
    });
  }

  public async clearLeftAside(): Promise<void> {
    const before = new Date(this.clock.now().getTime() - LEFT_ASIDE_MS);
    const worktrees = this.disk.worktreesFolder();
    for (const repository of await this.disk.folders(worktrees)) {
      await this.ignored.clearLeftAside({
        folder: join(worktrees, repository),
        before,
      });
    }
  }

  private async namedIn({
    worktree,
    ignored,
    searches,
  }: NamedInput): Promise<string[]> {
    const found = await this.storage.namedIn({
      folders: ignored
        .filter((path) => path.endsWith("/"))
        .map((path) => join(worktree, path.slice(0, -1))),
      names: [
        ...new Set([
          ...NAMES_THAT_PROTECT,
          ...searches.map(({ lookedFor }) => lookedFor),
        ]),
      ],
    });
    return found.map((path) => path.slice(worktree.length + 1));
  }

  private async foundByName({
    sizes,
    ...asked
  }: FoundByNameInput): Promise<IgnoredFilesFound[]> {
    const { worktree, ignored, searches } = asked;
    const named = await this.namedIn(asked);
    const searched = searches.map(({ matches }) =>
      this.searches.among({ ignored, named, matches }),
    );
    const measured = await this.storage.bytesOf(
      searched
        .flatMap(({ paths }) => paths)
        .filter((path) => !sizes.has(path))
        .map((path) => join(worktree, path)),
    );
    return searched.map(({ paths, held }) => ({
      held,
      files: paths.flatMap((path) => {
        const bytes = sizes.get(path) ?? measured.get(join(worktree, path));
        return bytes === undefined ? [] : [{ path, bytes }];
      }),
    }));
  }

  private async removeAmong(
    { taskId, matches, isAsked }: RemoveIgnoredInput,
    isLookedIn: PathMatch,
  ): Promise<IgnoredRemoved> {
    const removed: IgnoredRemoved = { bytes: 0, count: 0 };
    const worktree = await this.provenOwn(taskId);
    const listed =
      worktree === null ? null : await this.git.ignoredFiles(worktree);
    const ignored = listed?.filter(isLookedIn) ?? null;
    if (worktree === null || ignored === null) {
      return removed;
    }
    const { files } = await this.ignored.find({ worktree, ignored, matches });
    for (let at = 0; at < files.length; at += REMOVED_AT_ONCE) {
      const paths = files
        .slice(at, at + REMOVED_AT_ONCE)
        .map(({ path }) => path);
      const aside = await this.line.run(dirname(worktree), () =>
        this.setAside({ taskId, worktree, paths, isAsked }),
      );
      if (aside === null) {
        return removed;
      }
      for (const file of aside) {
        const bytes = await this.discarded(file);
        if (bytes !== null) {
          removed.bytes += bytes;
          removed.count += 1;
        }
      }
    }
    return removed;
  }

  private async setAside({
    taskId,
    worktree,
    paths,
    isAsked,
  }: BatchInput): Promise<FileSetAside[] | null> {
    if ((await this.provenOwn(taskId)) !== worktree) {
      return null;
    }
    const ignored = await this.git.onlyIgnored({ root: worktree, paths });
    if (ignored === null || !(await isAsked())) {
      return null;
    }
    const aside: FileSetAside[] = [];
    for (const path of paths) {
      const file = ignored.has(path)
        ? await this.oneSetAside(worktree, path)
        : null;
      if (file !== null) {
        aside.push(file);
      }
    }
    if (await this.isStillAsked(isAsked)) {
      return aside;
    }
    for (const file of aside) {
      await this.putBack(file);
    }
    return null;
  }

  private async isStillAsked(
    isAsked: RemoveIgnoredInput["isAsked"],
  ): Promise<boolean> {
    try {
      return await isAsked();
    } catch (error) {
      this.notRemoved(error);
      return false;
    }
  }

  private async putBack(file: FileSetAside): Promise<void> {
    try {
      await this.ignored.putBack(file);
    } catch (error) {
      this.logger.warn("a file set aside waits to go back to its place", {
        path: file.aside,
        err: error,
      });
    }
  }

  private async oneSetAside(
    worktree: string,
    path: string,
  ): Promise<FileSetAside | null> {
    try {
      return await this.ignored.setAside({ worktree, path });
    } catch (error) {
      this.notRemoved(error);
      return null;
    }
  }

  private async discarded(file: FileSetAside): Promise<number | null> {
    try {
      return await this.ignored.discard(file);
    } catch (error) {
      this.notRemoved(error);
      return null;
    }
  }

  private notRemoved(error: unknown): void {
    this.logger.warn("a file git ignores could not be removed", {
      err: error,
    });
  }

  private async provenOwn(taskId: string): Promise<string | null> {
    const row = await this.worktrees.getById(taskId);
    if (row?.ownsFolder() !== true) {
      return null;
    }
    const { path } = row;
    if ((await this.disk.presence(path)) !== "present") {
      return null;
    }
    const entries = await this.git.worktrees(path);
    const root = entries?.find(({ main }) => main) ?? null;
    if (entries === null || root === null) {
      return null;
    }
    const facts = await this.disk.removalFacts({ path, repoRoot: root.path });
    const entry = entries.find(
      (found) => found.path === path || found.path === facts.real,
    );
    const isOurs =
      entry !== undefined &&
      !entry.main &&
      (entry.locked === null || entry.locked === this.guard.lockReason(taskId));
    return isOurs && this.guard.assertRemovable(facts) === null ? path : null;
  }

  private topmost(seen: readonly string[], matches: PathMatch): Set<string> {
    const top = new Set<string>();
    for (const path of seen) {
      const names = path.replace(/\/$/u, "").split("/");
      if (names.some(isProtectedName)) {
        continue;
      }
      const at = names.findIndex((_, index) =>
        matches(names.slice(0, index + 1).join("/")),
      );
      if (at !== -1) {
        top.add(names.slice(0, at + 1).join("/"));
      }
    }
    return top;
  }
}
