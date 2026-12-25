import { DeleteDocumentCommand } from "@repo/core/modules/document/commands/delete-document/delete-document.command";
import {
  TaskFolderReadOnlyException,
  DocumentNotDeletableException,
} from "@repo/core/modules/document/domain/document/document.exceptions";
import { ListDocumentsQuery } from "@repo/core/modules/document/queries/list-documents/list-documents.query";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = documentTaskId(1);
const PICKED_UP_ID = documentTaskId(2);
const SLUG = "fix-the-login";
const FOLDER = `.verdikt/tasks/${SLUG}`;
const WRITTEN_AT = new Date("2026-11-01T08:00:00.000Z");

describe("DeleteDocumentCommandHandler", () => {
  let bed: DocumentBed;

  function deleteDocument(path: string, taskId = TASK_ID): Promise<void> {
    return bed.commands.execute(new DeleteDocumentCommand({ taskId, path }));
  }

  async function listedPaths(taskId = TASK_ID): Promise<string[]> {
    const list = await bed.queries.execute(new ListDocumentsQuery({ taskId }));
    return list.documents.map((document) => document.path);
  }

  function write(path: string): void {
    bed.disk.writeFile({ path, content: "# A document" });
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: WRITTEN_AT });
    bed = await bootDocuments();
    await bed.createTask({ index: 1, title: "Fix the login" });
    write(`${bed.taskFolderOf(SLUG)}/draft.md`);
    write(`${bed.taskFolderOf(SLUG)}/page.html`);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await bed.module.close();
  });

  it("deletes a document of the task folder, which leaves the list", async () => {
    await deleteDocument(`${FOLDER}/draft.md`);

    expect(bed.disk.files.has(`${bed.taskFolderOf(SLUG)}/draft.md`)).toBe(
      false,
    );
    await expect(listedPaths()).resolves.toEqual([
      `${FOLDER}/page.html`,
      `${FOLDER}/task.md`,
    ]);
  });

  it("deletes an image, a PDF or any other file of the task folder", async () => {
    write(`${bed.taskFolderOf(SLUG)}/shot.png`);
    write(`${bed.taskFolderOf(SLUG)}/spec.pdf`);
    write(`${bed.taskFolderOf(SLUG)}/notes.txt`);

    await deleteDocument(`${FOLDER}/shot.png`);
    await deleteDocument(`${FOLDER}/spec.pdf`);
    await deleteDocument(`${FOLDER}/notes.txt`);

    await expect(listedPaths()).resolves.toEqual([
      `${FOLDER}/draft.md`,
      `${FOLDER}/page.html`,
      `${FOLDER}/task.md`,
    ]);
  });

  it("does nothing for a document already gone", async () => {
    await expect(deleteDocument(`${FOLDER}/gone.md`)).resolves.toBeUndefined();
  });

  it("tells a read-only task folder, and keeps the document listed", async () => {
    bed.disk.makeReadOnly(bed.taskFolderOf(SLUG));

    await expect(deleteDocument(`${FOLDER}/draft.md`)).rejects.toBeInstanceOf(
      TaskFolderReadOnlyException,
    );
    expect(bed.disk.files.has(`${bed.taskFolderOf(SLUG)}/draft.md`)).toBe(true);
    await expect(listedPaths()).resolves.toContain(`${FOLDER}/draft.md`);
  });

  it("refuses the initial prompt", async () => {
    await expect(deleteDocument(`${FOLDER}/task.md`)).rejects.toBeInstanceOf(
      DocumentNotDeletableException,
    );
    expect(bed.disk.files.has(`${bed.taskFolderOf(SLUG)}/task.md`)).toBe(true);
  });

  it("refuses a file that is not a document of the task folder", async () => {
    write(`${bed.taskFolderOf(SLUG)}/.env`);
    write(`${bed.worktreeOf(SLUG)}/docs/plan.md`);
    write(`${bed.taskFolderOf(SLUG)}/deep/inside.md`);

    for (const path of [
      `${FOLDER}/.env`,
      "docs/plan.md",
      `${FOLDER}/deep/inside.md`,
      `.verdikt/tasks/other/draft.md`,
      `${FOLDER}/../${SLUG}/draft.md`,
      `/${FOLDER}/draft.md`,
    ]) {
      await expect(deleteDocument(path)).rejects.toBeInstanceOf(
        DocumentNotDeletableException,
      );
    }
    expect(bed.disk.files.has(`${bed.taskFolderOf(SLUG)}/.env`)).toBe(true);
    expect(bed.disk.files.has(`${bed.worktreeOf(SLUG)}/docs/plan.md`)).toBe(
      true,
    );
  });

  it("refuses a document of a picked up task, a copy of another member's", async () => {
    const repo = await bed.addRepo({ root: "/code/other" });
    await bed.module.get(TaskService).pickUp({
      taskId: PICKED_UP_ID,
      repoId: repo.id,
      orgId: "0190a3c2-7b1e-7c00-8000-00000000aaaa",
      memberId: "0190a3c2-7b1e-7c00-8000-00000000bbbb",
      memberName: "Grace",
      title: "Their plan",
      taskFolder: null,
      memberTaskState: "on",
      lockedCopies: () => Promise.resolve(null),
    });
    write(`${bed.taskFolderOf("their-plan")}/plan.md`);

    await expect(
      deleteDocument(".verdikt/tasks/their-plan/plan.md", PICKED_UP_ID),
    ).rejects.toBeInstanceOf(DocumentNotDeletableException);
    expect(
      bed.disk.files.has(`${bed.taskFolderOf("their-plan")}/plan.md`),
    ).toBe(true);
  });
});
