import { basename, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import type {
  FileWatch,
  FileWatchSignal,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import { FileWatcherService } from "@repo/core/modules/file-watcher/file-watcher.service";
import {
  type FolderPresence,
  INITIAL_PROMPT_FILE,
  type TaskFileDeletion,
  type TaskFolderHead,
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
  type WorktreeFileBytes,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  WORKTREE_FILES_PORT,
  type WorktreeFileListing,
  type WorktreeFilesPort,
} from "@repo/core/modules/worktree/adapters/worktree-files/worktree-files.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreePathDomainService } from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import { isTaskFolderName } from "@repo/server-contract/document-path";

const MAX_LISTED_FILES = 50_000;

const TASK_FOLDER_DEPTH = 2;

export type TaskFolderKeep = (name: string) => boolean;

export interface TaskFolderRequest {
  keep: TaskFolderKeep;
  headBytes: number;
}

export interface TaskFolderNamesRequest {
  taskId: string;
  keep: TaskFolderKeep;
}

export interface TaskFolderEntry extends TaskFolderHead {
  initialPrompt: boolean;
  path: string;
}

export type WorktreeFileTarget = { document: string } | { path: string };

export interface WorktreeFileRequest {
  maxBytes: number;
  sniffBytes: number;
}

export interface WorktreeFile extends WorktreeFileBytes {
  path: string;
}

export interface WorktreeProbeRequest {
  paths: readonly string[];
  sniffBytes: number;
}

export type FilesPlace = string | { repoId: string; root: string };

export interface TaskFolderWatchRequest {
  keep: TaskFolderKeep;
  onSignal: (signal: FileWatchSignal) => void;
}

@Injectable()
export class WorktreeFileService {
  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly paths: WorktreePathDomainService,
    private readonly watcher: FileWatcherService,
    @Inject(WORKTREE_FILES_PORT) private readonly listing: WorktreeFilesPort,
  ) {}

  public async readTaskFolder(
    taskId: string,
    request: TaskFolderRequest,
  ): Promise<TaskFolderEntry[]> {
    const worktree = await this.ownedPath(taskId);
    if (worktree === null) {
      return [];
    }
    const slug = basename(worktree);
    const heads = await this.disk.readTaskFolder({
      worktree,
      slug,
      keep: request.keep,
      headBytes: request.headBytes,
    });
    return heads.map((head) => ({
      ...head,
      initialPrompt: head.name === INITIAL_PROMPT_FILE,
      path: `${this.paths.taskFolder(slug)}/${head.name}`,
    }));
  }

  public isInitialPrompt(path: string): boolean {
    return basename(path) === INITIAL_PROMPT_FILE;
  }

  public async taskFolderNames({
    taskId,
    keep,
  }: TaskFolderNamesRequest): Promise<string[]> {
    const worktree = await this.ownedPath(taskId);
    if (worktree === null) {
      return [];
    }
    const names = await this.disk.taskFolderNames({
      worktree,
      slug: basename(worktree),
    });
    return names.filter(keep);
  }

  public async deleteTaskFile(
    taskId: string,
    name: string,
  ): Promise<TaskFileDeletion> {
    const worktree = await this.ownedPath(taskId);
    if (
      worktree === null ||
      !isTaskFolderName(name) ||
      !name.split("/").every((segment) => this.paths.isSegment(segment)) ||
      name === INITIAL_PROMPT_FILE
    ) {
      return "refused";
    }
    return this.disk.deleteTaskFile({
      worktree,
      slug: basename(worktree),
      name,
    });
  }

  public async listFiles(of: FilesPlace): Promise<WorktreeFileListing | null> {
    if (typeof of !== "string") {
      return this.listing.list({
        id: of.repoId,
        worktree: of.root,
        slug: null,
        maxFiles: MAX_LISTED_FILES,
      });
    }
    const worktree = await this.readyPath(of);
    if (worktree === null) {
      return null;
    }
    return this.listing.list({
      id: of,
      worktree,
      slug: basename(worktree),
      maxFiles: MAX_LISTED_FILES,
    });
  }

  public async watchTaskFolder(
    taskId: string,
    request: TaskFolderWatchRequest,
  ): Promise<FileWatch | null> {
    const worktree = await this.ownedPath(taskId);
    if (worktree === null) {
      return null;
    }
    const folder = await this.disk.resolveFolder({
      worktree,
      path: this.paths.taskFolder(basename(worktree)),
    });
    if (folder === null) {
      return null;
    }
    return this.watcher.watch({
      folder,
      depth: TASK_FOLDER_DEPTH,
      keep: (name) => isTaskFolderName(name) && request.keep(name),
      onSignal: request.onSignal,
    });
  }

  public async readFile(
    taskId: string,
    input: WorktreeFileTarget & WorktreeFileRequest,
  ): Promise<WorktreeFile | null> {
    const worktree = await this.readyPath(taskId);
    if (worktree === null) {
      return null;
    }
    const path =
      "document" in input
        ? this.paths.document({
            slug: basename(worktree),
            name: input.document,
          })
        : this.paths.safe(input.path);
    if (path === null) {
      return null;
    }
    const file = await this.disk.readFile({
      worktree,
      path,
      maxBytes: input.maxBytes,
      sniffBytes: input.sniffBytes,
    });
    return file === null ? null : { ...file, path };
  }

  public async probeFiles(
    taskId: string,
    request: WorktreeProbeRequest,
  ): Promise<(Uint8Array | null)[]> {
    const worktree = await this.readyPath(taskId);
    if (worktree === null) {
      return request.paths.map(() => null);
    }
    const safe = request.paths.map((path) => this.paths.safe(path));
    const asked = safe.filter((path) => path !== null);
    const heads = await this.disk.probeFiles({
      worktree,
      paths: asked,
      sniffBytes: request.sniffBytes,
    });
    let next = 0;
    return safe.map((path) => {
      if (path === null) {
        return null;
      }
      const head = heads[next] ?? null;
      next += 1;
      return head;
    });
  }

  public async taskFolderOf(taskId: string): Promise<string | null> {
    const worktree = await this.ownedPath(taskId);
    return worktree === null ? null : this.paths.taskFolder(basename(worktree));
  }

  public async taskFolderPresence(taskId: string): Promise<FolderPresence> {
    const worktree = await this.ownedPath(taskId);
    return worktree === null
      ? "missing"
      : this.disk.presence(
          join(worktree, this.paths.taskFolder(basename(worktree))),
        );
  }

  private async readyPath(taskId: string): Promise<string | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.isReady() === true ? worktree.path : null;
  }

  private async ownedPath(taskId: string): Promise<string | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.ownsFolder() === true ? worktree.path : null;
  }
}
