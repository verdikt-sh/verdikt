import { basename, join } from "node:path";

import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { isProtectedName } from "@repo/core/libs/fs/protected-names";
import {
  DeviceStorageService,
  type ListedItem,
  listedItem,
  type RemoveOne,
} from "@repo/core/modules/device-storage/device-storage.service";
import { GitService } from "@repo/core/modules/git/git.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  LANE_WORKTREE_REPOSITORY,
  type LaneWorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/lane-worktree/lane-worktree.repository.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreeIgnoredService } from "@repo/core/modules/worktree/services/worktree-ignored/worktree-ignored.service";

const WALKED_AT_ONCE = 2;

const LARGEST_IGNORED_LIST = 5000;

interface Folder {
  id: string;
  isLane: boolean;
  taskId: string;
  path: string;
}

interface WalkedFolder extends Folder {
  bytes: number;
  writtenAt: number | null;
  ignored: IgnoredPath[];
}

interface IgnoredPath {
  path: string;
  bytes: number;
  writtenAt: number | null;
}

function foldersAbove(path: string): string[] {
  const names = path.replace(/\/$/u, "").split("/").slice(0, -1);
  return names.map((_, index) => `${names.slice(0, index + 1).join("/")}/`);
}

function topmostOf(listed: readonly string[]): string[] {
  const above = new Set(listed.flatMap(foldersAbove));
  return listed
    .filter((path) => !above.has(path))
    .map((path) => path.replace(/\/$/u, ""))
    .filter((path) => !path.split("/").some(isProtectedName));
}

function sumOf(sizes: readonly { bytes: number }[]): number {
  return sizes.reduce((sum, { bytes }) => sum + bytes, 0);
}

@Injectable()
export class WorktreeStorageService implements OnModuleInit {
  private walking: Promise<WalkedFolder[]> | null = null;
  private isBehind = false;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(LANE_WORKTREE_REPOSITORY)
    private readonly lanes: LaneWorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly git: GitService,
    private readonly removal: WorktreeIgnoredService,
    private readonly storage: DeviceStorageService,
    private readonly logger: LoggingService,
  ) {}

  public onModuleInit(): void {
    this.storage.registerListed({
      name: "ignored-files",
      isSlow: true,
      items: () => this.ignored(),
      remove: () => this.removalOfIgnored(),
    });
    this.storage.registerListed({
      name: "worktrees",
      isSlow: true,
      items: () => this.rests(),
      remove: null,
    });
    this.storage.registerListed({
      name: "archived-documents",
      isSlow: false,
      items: () => this.keptDocuments(),
      remove: () => this.removalOfKeptDocuments(),
    });
  }

  private async ignored(): Promise<ListedItem[]> {
    return (await this.walked()).flatMap(({ id, taskId, ignored }) =>
      ignored.map(({ path, ...facts }) =>
        listedItem({ id: `${id}:${path}`, name: path, taskId, ...facts }),
      ),
    );
  }

  private async rests(): Promise<ListedItem[]> {
    return (await this.walked()).map(
      ({ id, taskId, path, bytes, writtenAt, ignored }) =>
        listedItem({
          writtenAt,
          id,
          name: basename(path),
          bytes: Math.max(0, bytes - sumOf(ignored)),
          taskId,
        }),
    );
  }

  private walked(): Promise<WalkedFolder[]> {
    const running = this.walking;
    if (running !== null && !this.isBehind) {
      return running;
    }
    this.isBehind = false;
    const again = (): Promise<WalkedFolder[]> => this.walk();
    const walking = (
      running === null ? again() : running.then(again, again)
    ).finally(() => {
      if (this.walking === walking) {
        this.walking = null;
        this.isBehind = false;
      }
    });
    this.walking = walking;
    return walking;
  }

  private async walk(): Promise<WalkedFolder[]> {
    const walked = await inBatches(await this.folders(), {
      size: WALKED_AT_ONCE,
      map: (folder) => this.walkFolder(folder),
    });
    return walked.filter((folder) => folder !== null);
  }

  private async folders(): Promise<Folder[]> {
    const [worktrees, lanes] = await Promise.all([
      this.worktrees.findAll(),
      this.lanes.findAll(),
    ]);
    return [
      ...worktrees
        .filter((worktree) => worktree.ownsFolder())
        .map(({ taskId, path }) => ({
          id: taskId,
          taskId,
          path,
          isLane: false,
        })),
      ...lanes
        .filter((lane) => lane.hasFolder())
        .map(({ id, taskId, path }) => ({ id, taskId, path, isLane: true })),
    ];
  }

  private async walkFolder(folder: Folder): Promise<WalkedFolder | null> {
    const ignored = await this.ignoredIn(folder);
    if (ignored.length > LARGEST_IGNORED_LIST) {
      this.logger.warn("some ignored paths of a worktree are not listed", {
        taskId: folder.taskId,
        ignored: ignored.length,
      });
    }
    const paths = ignored.slice(0, LARGEST_IGNORED_LIST);
    const places = [
      folder.path,
      ...paths.map((path) => join(folder.path, path)),
    ];
    const [sizes, written] = await Promise.all([
      this.storage.bytesInside({ folder: folder.path, paths }),
      this.storage.writtenAtOf(places),
    ]);
    const bytes = sizes.get(folder.path);
    return bytes === undefined
      ? null
      : {
          ...folder,
          bytes,
          writtenAt: written.get(folder.path) ?? null,
          ignored: paths.map((path) => ({
            path,
            bytes: sizes.get(join(folder.path, path)) ?? 0,
            writtenAt: written.get(join(folder.path, path)) ?? null,
          })),
        };
  }

  private async ignoredIn({ path, isLane }: Folder): Promise<string[]> {
    if (isLane || (await this.disk.presence(path)) !== "present") {
      return [];
    }
    const listed = await this.git.ignoredFiles(path);
    if (listed === null && (await this.git.findRepository(path)) !== null) {
      throw new Error(`git did not say what is ignored in ${path}`);
    }
    return topmostOf(listed ?? []);
  }

  private removalOfIgnored(): Promise<RemoveOne> {
    return Promise.resolve(async ({ id, taskId, name }, isFree) => {
      if (taskId === null || id !== `${taskId}:${name}`) {
        return false;
      }
      const isRemoved = await this.removal.removePath({
        taskId,
        path: name,
        isAsked: isFree,
      });
      this.isBehind = this.walking !== null;
      return isRemoved;
    });
  }

  private async keptDocuments(): Promise<ListedItem[]> {
    const folders = await this.keptFolders();
    const places = [...folders.values()].flat();
    const [sizes, written] = await Promise.all([
      this.storage.bytesOf(places),
      this.storage.writtenAtOf(places),
    ]);
    return inBatches([...folders], {
      size: WALKED_AT_ONCE,
      map: async ([taskId, paths]) => {
        const count = (await this.disk.keptDocuments(taskId))?.length ?? null;
        return listedItem({
          id: taskId,
          name:
            count === null
              ? "Documents"
              : `${String(count)} ${count === 1 ? "document" : "documents"}`,
          bytes: paths.reduce((sum, path) => sum + (sizes.get(path) ?? 0), 0),
          taskId,
          writtenAt: Math.max(...paths.map((path) => written.get(path) ?? 0)),
        });
      },
    });
  }

  private async keptFolders(): Promise<ReadonlyMap<string, string[]>> {
    const root = this.disk.keptDocumentsFolder();
    const names = await this.storage.namesIn(root);
    const folders = Map.groupBy(names, (name) => name.split(".")[0] ?? name);
    folders.delete("");
    return new Map(
      [...folders].map(([taskId, held]) => [
        taskId,
        held.map((name) => join(root, name)),
      ]),
    );
  }

  private async removalOfKeptDocuments(): Promise<RemoveOne> {
    const folders = await this.keptFolders();
    return async ({ id }) => {
      const folder = folders.get(id) ?? null;
      if (folder !== null) {
        await this.storage.removeFiles(folder);
      }
      return folder !== null;
    };
  }
}
