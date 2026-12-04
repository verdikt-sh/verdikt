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

const MAX_LISTED_FILES = 50_000;
const SEPARATOR = "/";

export interface TaskFolderRequest {
  extensions: readonly string[];
  headBytes: number;
}

export interface TaskFolderNamesRequest {
  taskId: string;
  extensions: readonly string[];
}

export interface TaskFolderEntry extends TaskFolderHead {
  initialPrompt: boolean;
  path: string;
}

export type TaskFileDeletion = "deleted" | "missing" | "refused";

export type WorktreeFileTarget = { document: string } | { path: string };

export type WorktreeLocateTarget = { path: string } | { absolutePath: string };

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

export interface LocatedWorktreeFile {
  path: string;
  taskDocument: boolean;
}

export interface TaskFolderWatchRequest {
  extensions: readonly string[];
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
    const worktree = await this.readyPath(taskId);
    if (worktree === null) {
      return [];
    }
    const slug = basename(worktree);
    const heads = await this.disk.readTaskFolder({
      worktree,
      slug,
      keep: this.paths.withExtensions(request.extensions),
      headBytes: request.headBytes,
    });
    return heads.map((head) => ({
      ...head,
      initialPrompt: head.name === INITIAL_PROMPT_FILE,
      path: `${this.paths.taskFolder(slug)}/${head.name}`,
    }));
  }

  public async taskFolderNames({
    taskId,
    extensions,
  }: TaskFolderNamesRequest): Promise<string[]> {
    const worktree = await this.readyPath(taskId);
    if (worktree === null) {
      return [];
    }
    const names = await this.disk.taskFolderNames({
      worktree,
      slug: basename(worktree),
    });
    return names.filter(this.paths.withExtensions(extensions));
  }

  public async deleteTaskFile(
    taskId: string,
    name: string,
  ): Promise<TaskFileDeletion> {
    const worktree = await this.readyPath(taskId);
    if (
      worktree === null ||
      !this.paths.isSegment(name) ||
      name === INITIAL_PROMPT_FILE
    ) {
      return "refused";
    }
    const deleted = await this.disk.deleteTaskFile({
      worktree,
      slug: basename(worktree),
      name,
    });
    return deleted ? "deleted" : "missing";
  }

  public async listFiles(taskId: string): Promise<WorktreeFileListing | null> {
    const worktree = await this.readyPath(taskId);
    if (worktree === null) {
      return null;
    }
    return this.listing.list({
      taskId,
      worktree,
      slug: basename(worktree),
      maxFiles: MAX_LISTED_FILES,
    });
  }

  public async watchTaskFolder(
    taskId: string,
    request: TaskFolderWatchRequest,
  ): Promise<FileWatch | null> {
    const worktree = await this.readyPath(taskId);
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
      keep: this.paths.withExtensions(request.extensions),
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

  public async locateFile(
    taskId: string,
    target: WorktreeLocateTarget,
  ): Promise<LocatedWorktreeFile | null> {
    const worktree = await this.readyPath(taskId);
    const asked =
      "absolutePath" in target
        ? this.paths.absolute(target.absolutePath)
        : this.paths.safe(target.path);
    if (worktree === null || asked === null) {
      return null;
    }
    const located = await this.disk.locateFile({ worktree, path: asked });
    const safe = located === null ? null : this.paths.safe(located);
    if (safe === null) {
      return null;
    }
    const folder = safe.slice(0, Math.max(0, safe.lastIndexOf(SEPARATOR)));
    return {
      path: safe,
      taskDocument: folder === this.paths.taskFolder(basename(worktree)),
    };
  }

  public async taskFolderOf(taskId: string): Promise<string | null> {
    const worktree = await this.readyPath(taskId);
    return worktree === null ? null : this.paths.taskFolder(basename(worktree));
  }

  public async taskFolderPresence(taskId: string): Promise<FolderPresence> {
    const worktree = await this.readyPath(taskId);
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
}
