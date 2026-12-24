import { Inject, Injectable } from "@nestjs/common";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { DocumentSourceService } from "@repo/core/modules/shareable-document/services/document-source/document-source.service";

@Injectable()
export class DocumentFactsService {
  public constructor(
    @Inject(SHAREABLE_DOCUMENT_DB) private readonly db: ShareableDocumentDb,
    private readonly source: DocumentSourceService,
  ) {}

  public async updatedAts(
    taskIds: readonly string[],
  ): Promise<Map<string, Date[]>> {
    const dates = new Map<string, Date[]>(
      taskIds.map((taskId) => [taskId, []]),
    );
    if (taskIds.length === 0) {
      return dates;
    }
    const rows = await this.db
      .selectFrom("document")
      .select(["task_id", "path", "size", "updated_at"])
      .where("task_id", "in", taskIds)
      .where("deleted_at", "is", null)
      .execute();
    const listed = await inBatches(rows, {
      size: FILE_READS_AT_ONCE,
      map: async (row) => ({
        row,
        hidden: await this.source.isCommandAlone({
          taskId: row.task_id,
          path: row.path,
          size: row.size,
        }),
      }),
    });
    for (const { row, hidden } of listed) {
      if (!hidden) {
        dates.get(row.task_id)?.push(row.updated_at);
      }
    }
    return dates;
  }
}
