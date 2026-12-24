import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const OWNER = "0190a3c2-7b1e-7c00-8000-0000000000e1";
const FIRST = new Date("2026-11-20T09:00:00.000Z");
const LATER = new Date("2026-11-22T09:00:00.000Z");

describe("DocumentService.updatedAts", () => {
  let bed: DocumentBed;

  beforeEach(async () => {
    bed = await bootDocuments();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function row({
    index,
    taskId,
    updatedAt,
    deletedAt = null,
    path = `.verdikt/tasks/a/${String(index)}.md`,
  }: {
    index: number;
    taskId: string;
    updatedAt: Date;
    deletedAt?: Date | null;
    path?: string;
  }): Promise<void> {
    await bed.module
      .get<symbol, ShareableDocumentDb>(SHAREABLE_DOCUMENT_DB)
      .insertInto("document")
      .values({
        id: documentTaskId(100 + index),
        org_id: ORG,
        owner: OWNER,
        task_id: taskId,
        path,
        content_hash: "hash",
        size: 10,
        created_at: FIRST,
        updated_at: updatedAt,
        deleted_at: deletedAt,
      })
      .execute();
  }

  it("gives when each live document of each task was last written", async () => {
    const first = documentTaskId(1);
    const second = documentTaskId(2);
    const empty = documentTaskId(3);
    await row({ index: 1, taskId: first, updatedAt: LATER });
    await row({ index: 2, taskId: first, updatedAt: FIRST });
    await row({ index: 5, taskId: first, updatedAt: LATER });
    await row({ index: 3, taskId: second, updatedAt: FIRST });
    await row({ index: 4, taskId: second, updatedAt: LATER, deletedAt: LATER });

    const dates = await bed.shareable.updatedAts([first, second, empty]);

    expect(
      [...dates].map(([taskId, updatedAts]) => [
        taskId,
        updatedAts
          .map((date) => date.getTime())
          .toSorted((left, right) => left - right),
      ]),
    ).toEqual([
      [first, [FIRST.getTime(), LATER.getTime(), LATER.getTime()]],
      [second, [FIRST.getTime()]],
      [empty, []],
    ]);
    await expect(bed.shareable.updatedAts([])).resolves.toEqual(new Map());
  });

  it("leaves out the prompt of a task that is a command alone, as the page of the task does", async () => {
    await bed.createTask({ index: 1, title: "/ship" });
    await bed.createTask({ index: 2, title: "/ship the new toolbar" });
    const alone = documentTaskId(1);
    const asked = documentTaskId(2);
    for (const [index, taskId] of [alone, asked].entries()) {
      await expect(bed.documents.archivableCount(taskId)).resolves.toBe(index);
      const folder = await bed.module.get(WorktreeService).taskFolderOf(taskId);
      await row({
        index: index + 1,
        taskId,
        path: `${folder ?? ""}/task.md`,
        updatedAt: FIRST,
      });
    }

    const dates = await bed.shareable.updatedAts([alone, asked]);

    expect(dates.get(alone)).toHaveLength(0);
    expect(dates.get(asked)).toHaveLength(1);
  });
});
