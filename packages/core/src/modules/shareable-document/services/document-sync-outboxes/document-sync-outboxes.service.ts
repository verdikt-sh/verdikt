import { Injectable } from "@nestjs/common";
import type {
  SyncOutbox,
  SyncSent,
  SyncUploadPageInput,
  SyncUploadScope,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import { DocumentService } from "@repo/core/modules/document/document.service";
import type {
  DocumentSaveArgs,
  DocumentUploadKind,
} from "@repo/core/modules/shareable-document/domain/document/document.types";
import { DocumentOutboxService } from "@repo/core/modules/shareable-document/services/document-outbox/document-outbox.service";
import { DocumentScanService } from "@repo/core/modules/shareable-document/services/document-scan/document-scan.service";

export const DOCUMENT_PAGE_SIZE = 20;

type DocumentSyncOutbox = SyncOutbox<DocumentSaveArgs>;

type Queue = Pick<
  DocumentSyncOutbox,
  "open" | "close" | "waiting" | "outboxPage"
>;

const NO_QUEUE: Queue = {
  open: () => Promise.resolve(),
  close: () => Promise.resolve(),
  waiting: () => Promise.resolve(0),
  outboxPage: () => Promise.resolve([]),
};

@Injectable()
export class DocumentSyncOutboxesService {
  readonly #outboxes: readonly DocumentSyncOutbox[];

  public constructor(
    private readonly outbox: DocumentOutboxService,
    private readonly scans: DocumentScanService,
    private readonly documents: DocumentService,
  ) {
    const queue: Queue = {
      open: (orgId) => outbox.open(orgId),
      close: (orgId) => outbox.close(orgId),
      waiting: (writer) => outbox.waiting(writer),
      outboxPage: (writer, limit) =>
        outbox.outboxPage(writer, Math.min(limit, DOCUMENT_PAGE_SIZE)),
    };
    this.#outboxes = [
      this.of("displayed", queue),
      this.of("markdown", NO_QUEUE),
      this.of("html", NO_QUEUE),
      this.of("image", NO_QUEUE),
      this.of("pdf", NO_QUEUE),
      this.of("other-file", NO_QUEUE),
    ];
  }

  public all(): readonly DocumentSyncOutbox[] {
    return this.#outboxes;
  }

  public ofTasks(
    writer: SyncWriter,
    taskIds: readonly string[],
  ): Promise<DocumentSaveArgs[]> {
    return this.outbox.ofTasks(writer, taskIds);
  }

  public async refused(
    writer: SyncWriter,
    sent: readonly SyncSent[],
  ): Promise<void> {
    await this.outbox.acknowledge(writer, sent);
    await this.scans.forget(sent.map(({ id }) => id));
  }

  private of(kind: DocumentUploadKind, queue: Queue): DocumentSyncOutbox {
    return {
      name: "document.save",
      ...queue,
      uploadPage: (input) => this.uploadPage(kind, input),
      uploadCount: (scope) => this.uploadCount(kind, scope),
      acknowledge: (writer, sent) => this.acknowledge(writer, sent),
      drop: (writer, ids) => this.drop(writer, ids),
    };
  }

  private uploadPage(
    kind: DocumentUploadKind,
    input: SyncUploadPageInput,
  ): Promise<DocumentSaveArgs[]> {
    return this.outbox.uploadPage({
      ...input,
      kind,
      limit: Math.min(input.limit, DOCUMENT_PAGE_SIZE),
      watched: this.watchedFor(kind),
    });
  }

  private uploadCount(
    kind: DocumentUploadKind,
    scope: SyncUploadScope,
  ): Promise<number> {
    return this.outbox.uploadCount(scope, {
      kind,
      watched: this.watchedFor(kind),
    });
  }

  private watchedFor(kind: DocumentUploadKind): readonly string[] {
    return kind === "displayed" ? this.documents.watchedTaskIds() : [];
  }

  private async acknowledge(
    writer: SyncWriter,
    sent: readonly SyncSent[],
  ): Promise<void> {
    await this.outbox.acknowledge(writer, sent);
    await this.scans.recheck(sent.map(({ id }) => id));
  }

  private async drop(
    writer: SyncWriter,
    ids: readonly string[],
  ): Promise<void> {
    await this.outbox.drop(writer, ids);
    await this.scans.forget(ids);
  }
}
