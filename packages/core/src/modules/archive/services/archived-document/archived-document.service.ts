import { basename } from "node:path";

import { Injectable } from "@nestjs/common";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import type {
  ArchivedDocumentResponseDto,
  ListArchivedDocumentsResponseDto,
} from "@repo/core/modules/archive/queries/list-archived-documents/list-archived-documents.response.dto";
import type { ReadArchivedDocumentResponseDto } from "@repo/core/modules/archive/queries/read-archived-document/read-archived-document.response.dto";
import {
  DocumentService,
  type DrawnFile,
} from "@repo/core/modules/document/document.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import {
  type ServerDocumentList,
  SyncService,
} from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  documentKindOf,
  isTextDocumentKind,
} from "@repo/server-contract/document-path";

export interface ArchivedDocumentInput {
  taskId: string;
  path: string;
}

type DocumentBytes =
  | { kind: "read"; bytes: Uint8Array }
  | { kind: "missing" }
  | { kind: "unreachable" };

const NO_BYTES = new Uint8Array();

@Injectable()
export class ArchivedDocumentService {
  public constructor(
    private readonly tasks: TaskService,
    private readonly worktrees: WorktreeService,
    private readonly documents: DocumentService,
    private readonly shareable: ShareableDocumentService,
    private readonly sync: SyncService,
  ) {}

  public async list(taskId: string): Promise<ListArchivedDocumentsResponseDto> {
    if ((await this.worktrees.taskFolderPresence(taskId)) === "present") {
      return { place: "here", documents: await this.inFolder(taskId) };
    }
    const kept = await this.shareable.keptShareableFiles(taskId);
    return kept === null
      ? this.onServer(taskId)
      : { place: "here", documents: await this.inCopy(taskId, kept) };
  }

  public async read(
    input: ArchivedDocumentInput,
  ): Promise<ReadArchivedDocumentResponseDto> {
    const read = await this.bytesOf(input);
    return read.kind === "read"
      ? {
          kind: "read",
          file: await this.documents.undatedOf({
            path: input.path,
            bytes: read.bytes,
          }),
        }
      : { kind: read.kind, file: null };
  }

  public async readDrawn(
    input: ArchivedDocumentInput,
  ): Promise<DrawnFile | null> {
    const mediaType = this.documents.mediaTypeToDraw(input.path);
    const read = await this.bytesOf(input);
    if (read.kind !== "read") {
      return null;
    }
    const size = read.bytes.byteLength;
    this.documents.refuseTooLargeToShow(input.path, size);
    return { name: basename(input.path), bytes: read.bytes, mediaType, size };
  }

  private async inFolder(
    taskId: string,
  ): Promise<ArchivedDocumentResponseDto[]> {
    const { documents, variantDocuments } = await this.documents.listOf(taskId);
    return [...documents, ...variantDocuments].map(
      ({ path, kind, title, excerpt, initialPrompt }) => ({
        path,
        kind,
        title,
        excerpt,
        initialPrompt,
      }),
    );
  }

  private inCopy(
    taskId: string,
    paths: readonly string[],
  ): Promise<ArchivedDocumentResponseDto[]> {
    return inBatches(paths, {
      size: FILE_READS_AT_ONCE,
      map: async (path) => {
        const kind = documentKindOf(path);
        const bytes =
          kind !== null && isTextDocumentKind(kind)
            ? await this.shareable.readKept({ taskId, path })
            : null;
        return this.listed(path, bytes ?? NO_BYTES);
      },
    }).then((listed) => listed.flat());
  }

  private async onServer(
    taskId: string,
  ): Promise<ListArchivedDocumentsResponseDto> {
    const listed = await this.serverList(taskId);
    if (listed.kind === "listed") {
      return {
        place: "server",
        documents: listed.documents.flatMap(({ path }) =>
          this.listed(path, NO_BYTES),
        ),
      };
    }
    return listed.kind === "unreachable"
      ? { place: "unreachable", documents: await this.lastKnown(taskId) }
      : { place: "here", documents: [] };
  }

  private async serverList(taskId: string): Promise<ServerDocumentList> {
    const listed = await this.sync.documentsOf(taskId);
    const owner = await this.tasks.ownerOf(taskId);
    return listed.kind === "no-server" &&
      owner !== null &&
      (await this.sync.isAttached(owner.orgId))
      ? { kind: "unreachable" }
      : listed;
  }

  private async lastKnown(
    taskId: string,
  ): Promise<ArchivedDocumentResponseDto[]> {
    const owner = await this.tasks.ownerOf(taskId);
    const rows =
      owner === null ? [] : await this.shareable.rowsOfTasks(owner, [taskId]);
    return rows.flatMap(({ path, deletedAt }) =>
      deletedAt === null ? this.listed(path, NO_BYTES) : [],
    );
  }

  private listed(
    path: string,
    bytes: Uint8Array,
  ): ArchivedDocumentResponseDto[] {
    const reading = this.documents.readingOf({ path, bytes });
    return reading === null
      ? []
      : [
          {
            path,
            ...reading,
            initialPrompt: this.worktrees.isInitialPrompt(path),
          },
        ];
  }

  private async bytesOf({
    taskId,
    path,
  }: ArchivedDocumentInput): Promise<DocumentBytes> {
    if (!(await this.tasks.isArchived(taskId))) {
      return { kind: "missing" };
    }
    const here =
      (await this.shareable.read({ taskId, path })) ??
      (await this.shareable.readKept({ taskId, path }));
    return here === null
      ? this.serverBytes({ taskId, path })
      : { kind: "read", bytes: here };
  }

  private async serverBytes({
    taskId,
    path,
  }: ArchivedDocumentInput): Promise<DocumentBytes> {
    const listed = await this.serverList(taskId);
    if (listed.kind !== "listed") {
      return {
        kind: listed.kind === "unreachable" ? "unreachable" : "missing",
      };
    }
    const document = listed.documents.find((other) => other.path === path);
    if (document === undefined) {
      return { kind: "missing" };
    }
    const { identity } = listed;
    const read = await this.sync.readDocument({ identity, taskId, document });
    return read.kind === "refused" ? { kind: "missing" } : read;
  }
}
