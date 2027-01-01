import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import {
  bootDocuments,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { ruleSending } from "@repo/core/test-utils/sending-testing";
import { expect, it } from "vitest";

it("holds the kept documents of a task while one of them waits to be sent", async () => {
  const bed = await bootDocuments();
  await bed.createTask({ index: 1, title: "Ship it", orgId: null });
  const db = bed.module.get<symbol, ShareableDocumentDb>(SHAREABLE_DOCUMENT_DB);
  const at = new Date("2026-11-14T10:00:00.000Z");
  const items = [1, 2].map((index) => ({
    kind: "archived-documents" as const,
    id: documentTaskId(index),
  }));
  const unsent = () =>
    bed.module.get(DeviceStorageService).removalHeldAmong(items);

  await expect(unsent()).resolves.toEqual([]);
  await db
    .insertInto("document")
    .values({
      id: "document-1",
      org_id: "org-1",
      owner: "member-1",
      task_id: documentTaskId(1),
      path: "plan.md",
      content_hash: "hash",
      size: 10,
      created_at: at,
      updated_at: at,
      deleted_at: null,
    })
    .execute();
  await db
    .insertInto("document_outbox")
    .values({ org_id: "org-1", document_id: "document-1", revision: 1 })
    .execute();

  await expect(unsent()).resolves.toEqual([items[0]]);
  await ruleSending(bed.module, {
    orgId: "org-1",
    rules: { documents: "never" },
  });
  await expect(unsent()).resolves.toEqual([]);
  await bed.module.close();
});
