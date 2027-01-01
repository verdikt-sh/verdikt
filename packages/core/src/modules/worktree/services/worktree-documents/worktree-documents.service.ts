import { basename, dirname } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type KeptDocumentReadInput,
  type KeptDocuments,
  type LeavingDocumentsPort,
  type PutBackDocuments,
  type PutBackFile,
  type PutBackKeptDocuments,
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreePathDomainService } from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import type { TaskFolderNamesRequest } from "@repo/core/modules/worktree/services/worktree-file/worktree-file.service";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";

export interface RestoreTaskFileInput {
  taskId: string;
  prompt: string | null;
}

export interface PutBackTaskFilesInput {
  taskId: string;
  files: readonly PutBackFile[];
}

export interface KeptFiles {
  taskFolder: string | null;
  paths: string[];
}

export interface KeepTaskDocumentsInput {
  taskId: string;
  paths: readonly string[];
}

@Injectable()
export class WorktreeDocumentsService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly line: WorktreeLineService,
    private readonly paths: WorktreePathDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public keepDocuments({
    taskId,
    paths,
  }: KeepTaskDocumentsInput): Promise<KeptDocuments | null> {
    return this.inLine(taskId, (worktree) =>
      this.disk.keepDocuments({ worktree, taskId, paths }),
    );
  }

  public keptDocuments(taskId: string): Promise<string[] | null> {
    return this.disk.keptDocuments(taskId);
  }

  public get leaving(): LeavingDocumentsPort {
    return this.disk.leaving;
  }

  public async keptFiles(taskId: string): Promise<KeptFiles | null> {
    const paths = await this.disk.keptDocuments(taskId);
    if (paths === null) {
      return null;
    }
    const named = paths.find((path) => this.paths.taskFolderNameOf(path));
    return { taskFolder: named === undefined ? null : dirname(named), paths };
  }

  public readKeptDocument(
    input: KeptDocumentReadInput,
  ): Promise<Uint8Array | null> {
    return this.disk.readKeptDocument(input);
  }

  public async keptTaskFolderNames({
    taskId,
    keep,
  }: TaskFolderNamesRequest): Promise<string[] | null> {
    const kept = await this.disk.keptDocuments(taskId);
    return (
      kept
        ?.flatMap((path) => this.paths.taskFolderNameOf(path) ?? [])
        .filter(keep) ?? null
    );
  }

  public putBackDocuments(
    taskId: string,
  ): Promise<PutBackKeptDocuments | null> {
    return this.inLine(taskId, (worktree) =>
      this.disk.putBackDocuments({ worktree, taskId }),
    );
  }

  public setKeptAside(taskId: string): Promise<string | null> {
    return this.disk.setKeptAside(taskId);
  }

  public putBackFiles({
    taskId,
    files,
  }: PutBackTaskFilesInput): Promise<PutBackDocuments | null> {
    return this.inLine(taskId, (worktree) =>
      this.disk.putBackFiles({ worktree, files }),
    );
  }

  public async restoreTaskFile({
    taskId,
    prompt,
  }: RestoreTaskFileInput): Promise<boolean> {
    const text = (await this.worktrees.getById(taskId))?.launchNote ?? prompt;
    if (text === null) {
      return false;
    }
    try {
      const written = await this.inLine(taskId, (worktree) =>
        this.disk.restoreTaskFile({
          worktree,
          slug: basename(worktree),
          prompt: text,
        }),
      );
      return written === true;
    } catch (error) {
      if (!(error instanceof ArgumentInvalidException)) {
        throw error;
      }
      this.logger.warn(
        "the task file of a restored task was not written back",
        {
          taskId,
          err: error,
        },
      );
      return false;
    }
  }

  private async inLine<T>(
    taskId: string,
    work: (worktree: string) => Promise<T>,
  ): Promise<T | null> {
    const queued = await this.readyPath(taskId);
    if (queued === null) {
      return null;
    }
    return this.line.run(dirname(queued), async () => {
      const worktree = await this.readyPath(taskId);
      return worktree === null ? null : work(worktree);
    });
  }

  private async readyPath(taskId: string): Promise<string | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.ownsFolder() === true ? worktree.path : null;
  }
}
