import { Injectable } from "@nestjs/common";
import type {
  SyncOutbox,
  SyncSent,
  SyncUploadPageInput,
  SyncUploadScope,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { DocumentService } from "@repo/core/modules/document/document.service";
import type {
  DocumentSaveArgs,
  DocumentUploadKind,
} from "@repo/core/modules/shareable-document/domain/document/document.types";
import { DocumentOutboxService } from "@repo/core/modules/shareable-document/services/document-outbox/document-outbox.service";
import { DocumentScanService } from "@repo/core/modules/shareable-document/services/document-scan/document-scan.service";
import { SendableDocumentsService } from "@repo/core/modules/shareable-document/services/sendable-documents/sendable-documents.service";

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
    private readonly sendable: SendableDocumentsService,
    storage: DeviceStorageService,
  ) {
    storage.holdWith({
      kind: "documents",
      held: (orgId) => outbox.waitingForRoom(orgId),
    });
    const queue: Queue = {
      open: (orgId) => outbox.open(orgId),
      close: (orgId) => outbox.close(orgId),
      waiting: (writer) => outbox.waiting(writer),
      outboxPage: (input, limit) => outbox.outboxPage(input, limit),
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

  private of(kind: DocumentUploadKind, queue: Queue): DocumentSyncOutbox {
    return {
      name: "document.save",
      pageMax: DOCUMENT_PAGE_SIZE,
      ...queue,
      uploadPage: (input) => this.uploadPage(kind, input),
      uploadCount: (scope) => this.uploadCount(kind, scope),
      acknowledge: (writer, sent) => this.acknowledge(writer, sent),
      drop: (writer, ids) => this.drop(writer, ids),
      requeue: (writer, ids) => this.outbox.requeue(writer, ids),
    };
  }

  private async uploadPage(
    kind: DocumentUploadKind,
    input: SyncUploadPageInput,
  ): Promise<DocumentSaveArgs[]> {
    if (input.again === true) {
      return this.storedPage(kind, input);
    }
    let { after } = input;
    for (;;) {
      const rows = await this.storedPage(kind, { ...input, after });
      const sendable = await this.sendable.pick(input.orgId, rows);
      await this.outbox.requeue(
        input,
        rows.filter((row) => !sendable.has(row)).map(({ id }) => id),
      );
      const last = rows.at(-1);
      if (last === undefined || sendable.size > 0) {
        return rows.filter((row) => sendable.has(row));
      }
      after = this.outbox.cursorOf(last);
    }
  }

  private storedPage(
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
