import { Inject, Injectable } from "@nestjs/common";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import type { DocumentFileState } from "@repo/db/sqlite/tables/document-file.table";

export interface DocumentFileStamp {
  path: string;
  stamp: string;
  state: DocumentFileState;
}

export type RefusedFile = Pick<DocumentFileStamp, "path" | "stamp"> & {
  taskId: string;
};

@Injectable()
export class DocumentFilesService {
  private refusedFiles: Promise<RefusedFile[]> | null = null;

  public constructor(
    @Inject(SHAREABLE_DOCUMENT_DB) private readonly db: ShareableDocumentDb,
  ) {}

  public async stampsOf(
    taskId: string,
  ): Promise<Map<string, DocumentFileStamp>> {
    const rows = await this.db
      .selectFrom("document_file")
      .select(["path", "stamp", "state"])
      .where("task_id", "=", taskId)
      .execute();
    return new Map(rows.map((row) => [row.path, row]));
  }

  public async stamp(
    taskId: string,
    stamps: readonly DocumentFileStamp[],
  ): Promise<void> {
    if (stamps.length === 0) {
      return;
    }
    await this.written(
      this.db
        .insertInto("document_file")
        .values(stamps.map((stamp) => ({ task_id: taskId, ...stamp })))
        .onConflict((conflict) =>
          conflict.columns(["task_id", "path"]).doUpdateSet((update) => ({
            stamp: update.ref("excluded.stamp"),
            state: update.ref("excluded.state"),
          })),
        )
        .execute(),
    );
  }

  public async refuse(taskId: string, path: string): Promise<string | null> {
    const row = await this.written(
      this.db
        .updateTable("document_file")
        .set({ state: "refused" })
        .where("task_id", "=", taskId)
        .where("path", "=", path)
        .returning("stamp")
        .executeTakeFirst(),
    );
    return row?.stamp ?? null;
  }

  public refused(): Promise<readonly RefusedFile[]> {
    if (this.refusedFiles === null) {
      const read = this.readRefused();
      this.refusedFiles = read;
      read.catch(() => {
        if (this.refusedFiles === read) {
          this.refusedFiles = null;
        }
      });
    }
    return this.refusedFiles;
  }

  public async forget(taskId: string, paths: readonly string[]): Promise<void> {
    if (paths.length === 0) {
      return;
    }
    await this.written(
      this.db
        .deleteFrom("document_file")
        .where("task_id", "=", taskId)
        .where("path", "in", paths)
        .execute(),
    );
  }

  public async forgetRefused(taskIds: readonly string[]): Promise<void> {
    if (taskIds.length === 0) {
      return;
    }
    await this.written(
      this.db
        .deleteFrom("document_file")
        .where("state", "=", "refused")
        .where("task_id", "in", taskIds)
        .execute(),
    );
  }

  private async readRefused(): Promise<RefusedFile[]> {
    const rows = await this.db
      .selectFrom("document_file")
      .select(["task_id", "path", "stamp"])
      .where("state", "=", "refused")
      .execute();
    return rows.map(({ task_id, ...file }) => ({ taskId: task_id, ...file }));
  }

  private async written<Result>(write: Promise<Result>): Promise<Result> {
    try {
      return await write;
    } finally {
      this.refusedFiles = null;
    }
  }
}
