import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  LOCKED_COPIES_DISK_PORT,
  LOCKED_COPIES_ROOT,
  type LockedCopiesContent,
  type LockedCopiesDiskPort,
  type LockedCopiesFiles,
  type LockedCopiesWritten,
} from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";

export const LOCKED_COPIES_WAIT_MS = 10_000;

const LATE = Symbol("late");

export type LockedCopiesProvider = () => Promise<LockedCopiesFiles | null>;

export interface WriteLockedCopiesInput {
  taskId: string;
  content: LockedCopiesFiles;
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

  public async writeAtCreation(
    worktreePath: string,
    reading: Promise<LockedCopiesFiles | null>,
  ): Promise<void> {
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
      .write({ worktreePath, content: this.inFolder(worktreePath, content) })
      .catch((error: unknown) => {
        this.logger.warn("the locked copies could not be written", {
          err: error,
        });
      });
  }

  public async write({
    taskId,
    content,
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
            content: this.inFolder(worktreePath, content),
          });
    });
  }

  public folderOf(worktreePath: string): string {
    return join(worktreePath, LOCKED_COPIES_ROOT, basename(worktreePath));
  }

  private inFolder(
    worktreePath: string,
    files: LockedCopiesFiles,
  ): LockedCopiesContent {
    return { ...files, folder: basename(worktreePath) };
  }

  private async readyPath(taskId: string): Promise<string | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.isReady() === true ? worktree.path : null;
  }
}
