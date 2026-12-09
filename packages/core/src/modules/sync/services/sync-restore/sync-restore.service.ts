import { Inject, Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import type {
  LogFields,
  LoggerPort,
} from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import type { ServerDocument } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  type PutBackDocuments,
  type PutBackFile,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

const READS_AT_ONCE = 4;

export type RestoreDocuments = Pick<
  ShareableDocumentService,
  "restorable" | "accepts"
>;

export type RestoreWorktrees = Pick<
  WorktreeService,
  "probeFiles" | "putBackFiles"
>;

export type RestoreTasks = Pick<TaskService, "ownerOf">;

export interface RestoreLogging {
  child(bindings: LogFields): Pick<LoggerPort, "warn" | "error">;
}

interface Wanted {
  identity: WriteIdentity;
  taskId: string;
}

@Injectable()
export class SyncRestoreService {
  private readonly logger: Pick<LoggerPort, "warn" | "error">;

  public constructor(
    private readonly sync: SyncSessionService,
    @Inject(ShareableDocumentService)
    private readonly documents: RestoreDocuments,
    @Inject(WorktreeService) private readonly worktrees: RestoreWorktrees,
    @Inject(TaskService) private readonly tasks: RestoreTasks,
    @Inject(LoggingService) logging: RestoreLogging,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async putBack(taskId: string): Promise<string[] | null> {
    try {
      const owner = await this.tasks.ownerOf(taskId);
      const identity =
        owner === null ? null : await this.sync.memberIdentity(owner.orgId);
      if (identity === null) {
        return null;
      }
      return await this.fetchMissing({ identity, taskId });
    } catch (error) {
      this.logger.error(
        "the server's documents of a task could not be put back",
        {
          taskId,
          err: error,
        },
      );
      return null;
    }
  }

  private async fetchMissing({
    identity,
    taskId,
  }: Wanted): Promise<string[] | null> {
    const listed = await this.sync.documents({ identity, taskId });
    if (!listed.ok) {
      this.logger.warn("the server did not list the documents of a task", {
        taskId,
        failure: listed.failure,
      });
      return null;
    }
    const wanted = await this.documents.restorable(taskId, listed.value);
    if (wanted === null) {
      return null;
    }
    const heads = await this.worktrees.probeFiles(taskId, {
      paths: wanted.map(({ path }) => path),
      sniffBytes: 0,
    });
    const there = wanted.filter((_document, index) => heads[index] !== null);
    const missing = wanted.filter((_document, index) => heads[index] === null);
    const read = await inBatches(missing, {
      size: READS_AT_ONCE,
      map: (document) => this.read({ identity, taskId }, document),
    });
    const files = read.filter((file) => file !== null);
    const placed =
      files.length === 0
        ? { putBack: [], alreadyThere: [] }
        : await this.worktrees.putBackFiles({ taskId, files });
    if (placed === null) {
      return null;
    }
    this.warnUnwritten(taskId, { files, placed });
    return [
      ...there.map(({ path }) => path),
      ...placed.putBack,
      ...placed.alreadyThere,
    ];
  }

  private warnUnwritten(
    taskId: string,
    {
      files,
      placed,
    }: { files: readonly PutBackFile[]; placed: PutBackDocuments },
  ): void {
    const done = new Set([...placed.putBack, ...placed.alreadyThere]);
    for (const { path } of files.filter((file) => !done.has(file.path))) {
      this.logger.warn("a document of the server could not be written", {
        taskId,
        path,
      });
    }
  }

  private async read(
    { identity, taskId }: Wanted,
    document: ServerDocument,
  ): Promise<PutBackFile | null> {
    const answer = await this.sync
      .readDocument({ identity, id: document.id })
      .catch((error: unknown) => {
        this.logger.warn("a document of the server could not be read", {
          taskId,
          id: document.id,
          err: error,
        });
        return null;
      });
    if (answer === null || !answer.ok || answer.value === null) {
      this.logger.warn("the server did not give a document back", {
        taskId,
        id: document.id,
      });
      return null;
    }
    const { bytes } = answer.value;
    if (!(await this.documents.accepts(document, bytes))) {
      this.logger.warn("a document of the server is not the one it listed", {
        taskId,
        id: document.id,
      });
      return null;
    }
    return { path: document.path, content: bytes };
  }
}
