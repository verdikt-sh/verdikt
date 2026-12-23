import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  LOCKED_COPIES_DISK_PORT,
  LOCKED_COPIES_ROOT,
  type LockedCopiesDiskPort,
  type LockedCopiesFiles,
  type LockedCopiesWritten,
} from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreePathDomainService } from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";

export const LOCKED_COPIES_WAIT_MS = 10_000;

const LATE = Symbol("late");

export type LockedCopiesProvider = () => Promise<LockedCopiesFiles | null>;

export interface WriteLockedCopiesInput {
  taskId: string;
  content: LockedCopiesFiles;
  folder: string | null;
}

interface WriteAtCreationInput {
  worktreePath: string;
  reading: Promise<LockedCopiesFiles | null>;
  folder: string | null;
}

export interface LeaveLockedFolderInput {
  taskId: string;
  from: string | null;
  to: string | null;
}

export interface RewriteLockedCopiesInput {
  taskId: string;
  lockedCopies: LockedCopiesProvider;
  folder: string | null;
}

@Injectable()
export class WorktreeLockedCopiesService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(LOCKED_COPIES_DISK_PORT)
    private readonly disk: LockedCopiesDiskPort,
    private readonly line: WorktreeLineService,
    private readonly paths: WorktreePathDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public readSafely(
    provider: LockedCopiesProvider,
  ): Promise<LockedCopiesFiles | null> {
    return Promise.resolve()
      .then(provider)
      .catch((error: unknown) => {
        this.logger.warn("the locked copies could not be read", {
          err: error,
        });
        return null;
      });
  }

  public async writeAtCreation({
    worktreePath,
    reading,
    folder,
  }: WriteAtCreationInput): Promise<void> {
    const stop = new AbortController();
    const content = await Promise.race([
      reading,
      delay(LOCKED_COPIES_WAIT_MS, LATE, { signal: stop.signal }).catch(
        () => null,
      ),
    ]);
    stop.abort();
    if (content === LATE) {
      this.logger.warn("the locked copies took too long to read");
      return;
    }
    if (content === null) {
      this.logger.warn("the worktree starts without its locked copies");
      return;
    }
    await this.disk
      .write({
        worktreePath,
        content: { ...content, folder: this.nameOf(worktreePath, folder) },
      })
      .catch((error: unknown) => {
        this.logger.warn("the locked copies could not be written", {
          err: error,
        });
      });
  }

  public async write({
    taskId,
    content,
    folder,
  }: WriteLockedCopiesInput): Promise<LockedCopiesWritten | null> {
    const queued = await this.readyPath(taskId);
    if (queued === null) {
      return null;
    }
    return this.line.run(dirname(queued), async () => {
      const worktreePath = await this.readyPath(taskId);
      return worktreePath === null
        ? null
        : this.disk.write({
            worktreePath,
            content: {
              ...content,
              folder: this.nameOf(worktreePath, folder),
            },
          });
    });
  }

  public async rewrite({
    taskId,
    lockedCopies,
    folder,
  }: RewriteLockedCopiesInput): Promise<LockedCopiesWritten | null> {
    const content = await this.readSafely(lockedCopies);
    return content === null ? null : this.write({ taskId, content, folder });
  }

  public async leave({
    taskId,
    from,
    to,
  }: LeaveLockedFolderInput): Promise<void> {
    const queued = await this.readyPath(taskId);
    if (queued === null) {
      return;
    }
    await this.line.run(dirname(queued), async () => {
      const worktreePath = await this.readyPath(taskId);
      if (worktreePath === null) {
        return;
      }
      const left = this.nameOf(worktreePath, from);
      if (left !== this.nameOf(worktreePath, to)) {
        await this.disk.remove({ worktreePath, folder: left });
      }
    });
  }

  public folderOf(worktreePath: string, folder: string | null): string {
    return join(
      worktreePath,
      LOCKED_COPIES_ROOT,
      this.nameOf(worktreePath, folder),
    );
  }

  private nameOf(worktreePath: string, folder: string | null): string {
    return folder !== null && this.paths.isSegment(folder)
      ? folder
      : basename(worktreePath);
  }

  private async readyPath(taskId: string): Promise<string | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.ownsFolder() === true ? worktree.path : null;
  }
}
