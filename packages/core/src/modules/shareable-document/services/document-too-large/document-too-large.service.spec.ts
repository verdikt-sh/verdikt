import { EventBus, ofType } from "@nestjs/cqrs";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { DocumentHeldBackEvent } from "@repo/core/modules/shareable-document/domain/document/document-held-back.event";
import type { TooLargeDocument } from "@repo/core/modules/shareable-document/shareable-document.service";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import type { DocumentSettings } from "@repo/server-contract/document-path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = documentTaskId(1);
const WRITER = {
  orgId: "0190a3c2-7b1e-7c00-8000-00000000a001",
  owner: "0190a3c2-7b1e-7c00-8000-00000000b001",
};
const EARLIER = new Date("2026-11-01T10:00:00.000Z");
const LATER = new Date("2026-11-01T11:00:00.000Z");
const KEPT: DocumentSettings = { keptKinds: ["markdown"], maxBytes: 1024 };

function pathOf(name: string): string {
  return `.verdikt/tasks/fix-the-login/${name}`;
}

describe("DocumentTooLargeService", () => {
  let bed: DocumentBed;
  let folder: string;

  function write(name: string, size: number): void {
    writeAt(EARLIER, { name, size });
  }

  function rewrite(name: string, size: number): void {
    writeAt(LATER, { name, size });
  }

  function writeAt(
    at: Date,
    { name, size }: { name: string; size: number },
  ): void {
    bed.disk.writeFile({
      path: `${folder}/${name}`,
      content: "x".repeat(size),
      at,
    });
  }

  async function found(): Promise<Omit<TooLargeDocument, "taskId">[]> {
    const documents = await bed.shareable.tooLarge(WRITER);
    return documents.map(({ taskId, ...document }) => {
      expect(taskId).toBe(TASK_ID);
      return document;
    });
  }

  beforeEach(async () => {
    bed = await bootDocuments();
    await bed.module.get(PreferenceService).attachOrganisation(WRITER);
    await bed.createTask({
      index: 1,
      title: "Fix the login",
      orgId: WRITER.orgId,
    });
    folder = bed.taskFolderOf("fix-the-login");
    await bed.shareable.syncOutboxes()[0]?.open(WRITER.orgId);
    await bed.shareable.follow(WRITER.orgId, KEPT);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("names a document over the limit with its size, and never one whose kind is left out", async () => {
    write("big.md", 2048);
    write("big.pdf", 4096);
    await bed.shareable.scan(TASK_ID);

    await expect(found()).resolves.toEqual([
      { path: pathOf("big.md"), size: 2048, maxBytes: 1024, since: EARLIER },
    ]);
    await expect(
      bed.shareable.tooLarge({ ...WRITER, owner: documentTaskId(8) }),
    ).resolves.toEqual([]);
  });

  it("forgets it once the document is shorter, the limit higher or the file gone", async () => {
    write("shorter.md", 2048);
    write("gone.md", 2048);
    write("kept.md", 1500);
    await bed.shareable.scan(TASK_ID);

    rewrite("shorter.md", 10);
    bed.disk.files.delete(`${folder}/gone.md`);
    await bed.shareable.scan(TASK_ID);
    const left = await found();
    await bed.shareable.follow(WRITER.orgId, { ...KEPT, maxBytes: 1500 });

    expect(left.map(({ path }) => path)).toEqual([pathOf("kept.md")]);
    await expect(found()).resolves.toEqual([]);
  });

  it("names a document the server alone finds too large, without a limit, until it changes", async () => {
    write("plan.md", 100);
    await bed.shareable.scan(TASK_ID);
    const document = { taskId: TASK_ID, path: pathOf("plan.md") };

    await bed.shareable.refuse({ ...document, notShared: "kind" });
    await expect(found()).resolves.toEqual([]);
    await bed.shareable.refuse({ ...document, notShared: "size" });

    await expect(found()).resolves.toEqual([
      { path: document.path, size: 100, maxBytes: null, since: EARLIER },
    ]);
    rewrite("plan.md", 90);
    await bed.shareable.scan(TASK_ID);
    await expect(found()).resolves.toEqual([]);
  });

  it("names a document the first upload leaves out since the limit went down", async () => {
    write("plan.md", 1000);
    await bed.shareable.scan(TASK_ID);
    await bed.shareable.follow(WRITER.orgId, { ...KEPT, maxBytes: 500 });
    const before = await found();

    await bed.shareable.inventory({ ...WRITER, since: null });

    expect(before).toEqual([]);
    await expect(found()).resolves.toMatchObject([
      { path: pathOf("plan.md"), maxBytes: 500 },
    ]);
  });

  function heard(): string[] {
    const told: string[] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(DocumentHeldBackEvent))
      .subscribe(({ orgId }) => told.push(orgId));
    return told;
  }

  it("tells when the documents held back for their size change, and nothing when a scan finds the same", async () => {
    const told = heard();

    write("big.md", 2048);
    await bed.shareable.scan(TASK_ID);
    await bed.shareable.scan(TASK_ID);
    expect(told).toEqual([WRITER.orgId]);
    bed.disk.files.delete(`${folder}/big.md`);
    await bed.shareable.scan(TASK_ID);

    expect(told).toEqual([WRITER.orgId, WRITER.orgId]);
  });

  it("tells nothing of a document held back for its kind", async () => {
    const told = heard();

    write("big.pdf", 4096);
    await bed.shareable.scan(TASK_ID);
    rewrite("big.pdf", 5000);
    await bed.shareable.scan(TASK_ID);
    bed.disk.files.delete(`${folder}/big.pdf`);
    await bed.shareable.scan(TASK_ID);

    expect(told).toEqual([]);
  });

  it("tells once when new settings change what several tasks hold back, and nothing when they change none of it", async () => {
    write("big.md", 2048);
    await bed.shareable.scan(TASK_ID);
    await bed.createTask({
      index: 2,
      title: "Export the invoices",
      orgId: WRITER.orgId,
    });
    bed.disk.writeFile({
      path: `${bed.taskFolderOf("export-the-invoices")}/large.md`,
      content: "x".repeat(3000),
      at: EARLIER,
    });
    await bed.shareable.scan(documentTaskId(2));
    const told = heard();

    await bed.shareable.follow(WRITER.orgId, {
      keptKinds: ["markdown", "html"],
      maxBytes: 1024,
    });
    expect(told).toEqual([]);
    await bed.shareable.follow(WRITER.orgId, { ...KEPT, maxBytes: 4000 });

    expect(told).toEqual([WRITER.orgId]);
  });
});
