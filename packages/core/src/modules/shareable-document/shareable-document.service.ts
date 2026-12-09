import { Inject, Injectable } from "@nestjs/common";
import type { SyncOutbox } from "@repo/core/libs/sync/sync-outbox";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
  type DocumentWriter,
  type TaskWriter,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import type {
  DocumentReadInput,
  DocumentSaveArgs,
  DocumentUploadScope,
} from "@repo/core/modules/shareable-document/domain/document/document.types";
import { ShareableDocumentDomainService } from "@repo/core/modules/shareable-document/domain/services/shareable-document/shareable-document.domain-service";
import { DocumentFactsService } from "@repo/core/modules/shareable-document/services/document-facts/document-facts.service";
import { DocumentScanService } from "@repo/core/modules/shareable-document/services/document-scan/document-scan.service";
import {
  type DocumentSourceFile,
  DocumentSourceService,
} from "@repo/core/modules/shareable-document/services/document-source/document-source.service";
import { DocumentSyncOutboxesService } from "@repo/core/modules/shareable-document/services/document-sync-outboxes/document-sync-outboxes.service";
import type { ShareableTask } from "@repo/core/modules/task/task.service";

export type {
  DocumentReadInput,
  DocumentSaveArgs,
  DocumentUploadScope,
} from "@repo/core/modules/shareable-document/domain/document/document.types";

export type { DocumentSourceFile };

export interface ListedDocument {
  path: string;
  contentHash: string;
}

@Injectable()
export class ShareableDocumentService {
  public constructor(
    private readonly syncs: DocumentSyncOutboxesService,
    private readonly source: DocumentSourceService,
    private readonly scans: DocumentScanService,
    private readonly shareable: ShareableDocumentDomainService,
    private readonly facts: DocumentFactsService,
    @Inject(DOCUMENT_REPOSITORY)
    private readonly documents: DocumentRepositoryPort,
  ) {}

  public leaveOrganisation(orgId: string, to: DocumentWriter): Promise<void> {
    return this.documents.leaveOrganisation(orgId, to);
  }

  public followTasks(tasks: readonly TaskWriter[]): Promise<void> {
    return this.documents.followTasks(tasks);
  }

  public updatedAts(taskIds: readonly string[]): Promise<Map<string, Date[]>> {
    return this.facts.updatedAts(taskIds);
  }

  public countShareable(task: ShareableTask): Promise<number> {
    return this.source.count(task);
  }

  public shareableFiles(
    task: ShareableTask,
  ): Promise<DocumentSourceFile[] | null> {
    return this.source.files(task);
  }

  public keptShareableFiles(taskId: string): Promise<string[] | null> {
    return this.source.keptFiles(taskId);
  }

  public restorable<Listed extends ListedDocument>(
    taskId: string,
    listed: readonly Listed[],
  ): Promise<Listed[] | null> {
    return this.source.restorable(taskId, listed);
  }

  public async accepts(
    { path, contentHash }: ListedDocument,
    bytes: Uint8Array,
  ): Promise<boolean> {
    const content = await this.shareable.contentOf(path, bytes);
    return content?.contentHash === contentHash;
  }

  public syncOutboxes(): readonly SyncOutbox<DocumentSaveArgs>[] {
    return this.syncs.all();
  }

  public scan(taskId: string): Promise<void> {
    return this.scans.scan(taskId);
  }

  public inventory(scope: DocumentUploadScope): Promise<number> {
    return this.scans.inventory(scope);
  }

  public refuse(document: DocumentReadInput): Promise<void> {
    return this.scans.refuse(document);
  }

  public async read(input: DocumentReadInput): Promise<Uint8Array | null> {
    const maxBytes = this.shareable.maxBytesOf(input.path);
    if (maxBytes === null) {
      return null;
    }
    const read = await this.source.read({ ...input, maxBytes });
    return read?.complete === true ? read.bytes : null;
  }

  public readKept(input: DocumentReadInput): Promise<Uint8Array | null> {
    const maxBytes = this.shareable.maxBytesOf(input.path);
    return maxBytes === null
      ? Promise.resolve(null)
      : this.source.readKept({ ...input, maxBytes });
  }
}
