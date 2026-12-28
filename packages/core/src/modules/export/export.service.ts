import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type CommentThreadResponseDto,
  CommentService,
} from "@repo/core/modules/comment/comment.service";
import {
  ARCHIVE_WRITER_PORT,
  type ArchiveWriterPort,
  type ArchiveWriting,
} from "@repo/core/modules/export/adapters/archive-writer/archive-writer.port";
import {
  ExportFailedException,
  ExportNotFoundException,
} from "@repo/core/modules/export/domain/export/export.exceptions";
import type {
  Exported,
  ExportedDocument,
  ExportTaskEntry,
  ExportThreadSource,
} from "@repo/core/modules/export/domain/export/export.types";
import { ExportManifestDomainService } from "@repo/core/modules/export/domain/services/export-manifest/export-manifest.domain-service";
import { ExportNameDomainService } from "@repo/core/modules/export/domain/services/export-name/export-name.domain-service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { OpenInService } from "@repo/core/modules/open-in/open-in.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import {
  type TaskSummary,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { authorLine } from "@repo/sdk/author-line";
import { documentContentHash } from "@repo/server-contract/document-content";

const MANIFEST_FILE = "manifest.json";
const MANIFEST_INDENT = 2;

interface DocumentSource {
  paths: string[];
  read: (path: string) => Promise<Uint8Array | null>;
}

function threadSourceOf(thread: CommentThreadResponseDto): ExportThreadSource {
  return {
    ...thread,
    comments: thread.comments.map((comment) => ({
      ...comment,
      author: { name: authorLine(comment) },
    })),
  };
}

export type { Exported } from "@repo/core/modules/export/domain/export/export.types";

@Injectable()
export class ExportService {
  private readonly logger: LoggerPort;
  private readonly encoder = new TextEncoder();

  public constructor(
    private readonly tasks: TaskService,
    private readonly documents: ShareableDocumentService,
    private readonly comments: CommentService,
    private readonly openIn: OpenInService,
    private readonly worktrees: WorktreeService,
    private readonly manifests: ExportManifestDomainService,
    private readonly names: ExportNameDomainService,
    @Inject(ARCHIVE_WRITER_PORT) private readonly writer: ArchiveWriterPort,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "export" });
  }

  public async run(): Promise<Exported> {
    try {
      return await this.write(this.clock.now());
    } catch (error) {
      this.logger.error("the export could not be written", { err: error });
      throw new ExportFailedException(
        "the export could not be written",
        error instanceof Error ? { cause: error } : {},
      );
    }
  }

  public async reveal(name: string): Promise<void> {
    const path = await this.writer.locate(name);
    if (path === null) {
      throw new ExportNotFoundException(
        "the export is no longer in Downloads",
        {
          metadata: { name },
        },
      );
    }
    await this.openIn.reveal(path);
  }

  private async write(at: Date): Promise<Exported> {
    const archive = await this.writer.open(this.names.archiveName(at));
    try {
      const tasks: ExportTaskEntry[] = [];
      const summaries = this.manifests.folders(await this.tasks.summaries());
      for (const { task, folder } of summaries) {
        tasks.push(await this.writeTask(archive, { task, folder }));
      }
      const manifest = this.manifests.manifest({ exportedAt: at, tasks });
      await archive.add({
        path: MANIFEST_FILE,
        bytes: this.encoder.encode(
          `${JSON.stringify(manifest, null, MANIFEST_INDENT)}\n`,
        ),
      });
      return await archive.close();
    } catch (error) {
      await archive.abort();
      throw error;
    }
  }

  private async writeTask(
    archive: ArchiveWriting,
    { task, folder }: { task: TaskSummary; folder: string },
  ): Promise<ExportTaskEntry> {
    const [source, threads] = await Promise.all([
      this.sourceOf(task),
      this.comments.threadsOf(task.taskId),
    ]);
    const names = this.manifests.files(
      source.paths,
      (path) => this.worktrees.taskFolderFileOf(path)?.name ?? null,
    );
    const files = new Map<string, string>();
    const documents: ExportedDocument[] = [];
    for (const [path, file] of names) {
      const bytes = await source.read(path);
      if (bytes !== null) {
        await archive.add({ path: `${folder}/${file}`, bytes });
        files.set(path, file);
        documents.push({
          file,
          size: bytes.byteLength,
          sha256: await documentContentHash(bytes),
        });
      }
    }
    return {
      folder,
      task,
      files,
      documents,
      threads: threads.map(threadSourceOf),
    };
  }

  private async sourceOf(task: TaskSummary): Promise<DocumentSource> {
    const { taskId } = task;
    const live = task.archived
      ? null
      : await this.documents.shareableFiles(task);
    if (live !== null) {
      return {
        paths: live.map(({ path }) => path),
        read: (path) => this.documents.read({ taskId, path }),
      };
    }
    return {
      paths: (await this.documents.keptShareableFiles(taskId)) ?? [],
      read: (path) => this.documents.readKept({ taskId, path }),
    };
  }
}
