import { Inject, Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import type {
  LogFields,
  LoggerPort,
} from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { ServerDocument } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { SyncDocumentService } from "@repo/core/modules/sync/services/sync-document/sync-document.service";
import {
  type PutBackDocuments,
  type PutBackFile,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

const READS_AT_ONCE = 4;

export type RestoreDocuments = Pick<
  ShareableDocumentService,
  "accepts" | "readKept" | "restorable"
>;

export type RestoreWorktrees = Pick<
  WorktreeService,
  "probeFiles" | "putBackFiles"
>;

export interface RestoreLogging {
  child(bindings: LogFields): Pick<LoggerPort, "warn" | "error">;
}

@Injectable()
export class SyncRestoreService {
  private readonly logger: Pick<LoggerPort, "warn" | "error">;

  public constructor(
    private readonly server: SyncDocumentService,
    @Inject(ShareableDocumentService)
    private readonly documents: RestoreDocuments,
    @Inject(WorktreeService) private readonly worktrees: RestoreWorktrees,
    @Inject(LoggingService) logging: RestoreLogging,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async putBack(taskId: string): Promise<string[] | null> {
    try {
      return await this.fetchMissing(taskId);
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

  private async fetchMissing(taskId: string): Promise<string[] | null> {
    const listed = await this.server.list(taskId);
    if (listed.kind !== "listed") {
      return null;
    }
    const { identity } = listed;
    const wanted = await this.documents.restorable(taskId, listed.documents);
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
      map: async (document): Promise<PutBackFile[]> => {
        const kept = await this.keptAsListed(taskId, document);
        if (kept !== null) {
          return [{ path: document.path, content: kept }];
        }
        const answer = await this.server.read({ identity, taskId, document });
        return answer.kind === "read"
          ? [{ path: document.path, content: answer.bytes }]
          : [];
      },
    });
    const files = read.flat();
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

  private async keptAsListed(
    taskId: string,
    document: ServerDocument,
  ): Promise<Uint8Array | null> {
    const { path } = document;
    const bytes = await this.documents
      .readKept({ taskId, path })
      .catch(() => null);
    return bytes !== null && (await this.documents.accepts(document, bytes))
      ? bytes
      : null;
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
}
