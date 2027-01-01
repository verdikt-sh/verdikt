import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { SendableDocumentsService } from "@repo/core/modules/shareable-document/services/sendable-documents/sendable-documents.service";

@Injectable()
export class UnsentDocumentService implements OnModuleInit {
  public constructor(
    @Inject(SHAREABLE_DOCUMENT_DB) private readonly db: ShareableDocumentDb,
    private readonly sendable: SendableDocumentsService,
    private readonly storage: DeviceStorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.holdRemovalWith({
      kind: "archived-documents",
      held: () => this.tasksWithUnsent(),
    });
  }

  private async tasksWithUnsent(): Promise<ReadonlySet<string>> {
    const unsent = new Set<string>();
    const rows = await this.db
      .selectFrom("document_outbox")
      .innerJoin("document", "document.id", "document_outbox.document_id")
      .select(["document_outbox.org_id", "document.task_id", "document.path"])
      .execute();
    for (const [orgId, queued] of Map.groupBy(rows, (row) => row.org_id)) {
      const waiting = await this.sendable.sentByRule(orgId, queued);
      for (const { task_id: taskId } of waiting) {
        unsent.add(taskId);
      }
    }
    return unsent;
  }
}
