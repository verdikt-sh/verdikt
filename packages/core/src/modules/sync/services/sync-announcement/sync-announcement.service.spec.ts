import { Module } from "@nestjs/common";
import { CoreCommentModule } from "@repo/core/modules/comment/comment.module";
import { CoreShareableDocumentModule } from "@repo/core/modules/shareable-document/shareable-document.module";
import { SyncAnnouncementService } from "@repo/core/modules/sync/services/sync-announcement/sync-announcement.service";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { archiveTask, deleteTask } from "@repo/core/test-utils/archive-testing";
import {
  deleteComment,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  imports: [CoreTaskModule, CoreShareableDocumentModule, CoreCommentModule],
  providers: [SyncAnnouncementService],
})
class SyncAnnouncementFixtureModule {}

const AT = new Date("2026-11-23T10:00:00.000Z");
function commentId(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-0000000c${String(index).padStart(4, "0")}`;
}

describe("SyncAnnouncementService", () => {
  let bed: DocumentBed;
  let announcements: SyncAnnouncementService;

  function writeDocuments(slug: string, names: readonly string[]): void {
    for (const name of names) {
      bed.disk.writeFile({
        path: `${bed.taskFolderOf(slug)}/${name}`,
        content: `# ${name}`,
      });
    }
  }

  beforeEach(async () => {
    bed = await bootDocuments({
      imports: [...soloServerModules(), SyncAnnouncementFixtureModule],
    });
    announcements = bed.module.get(SyncAnnouncementService);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("counts nothing on a Mac with no task", async () => {
    await expect(announcements.counts()).resolves.toEqual({
      tasks: 0,
      documents: 0,
      comments: 0,
    });
  });

  it("counts the live tasks, every file named in their task folder, and the live comments", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    writeDocuments("fix-the-login", ["plan.md", "page.HTML", "notes.txt"]);
    writeDocuments("ship-the-export", ["review.html"]);
    bed.disk.writeFile({
      path: `${bed.taskFolderOf("fix-the-login")}/deep/inside.md`,
      content: "# Inside",
    });
    const path = ".verdikt/tasks/fix-the-login/plan.md";
    await writeCommentThread(bed.commands, {
      threadId: commentId(10),
      taskId: documentTaskId(1),
      path,
      commentIds: [commentId(11), commentId(12)],
    });
    await writeCommentThread(bed.commands, {
      threadId: commentId(20),
      taskId: documentTaskId(2),
      path,
      commentIds: [commentId(21), commentId(22)],
    });
    await deleteComment(bed.commands, {
      threadId: commentId(20),
      commentId: commentId(22),
    });

    await expect(announcements.counts()).resolves.toEqual({
      tasks: 2,
      documents: 6,
      comments: 3,
    });
  });

  it("leaves a deleted task and its documents out", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    writeDocuments("ship-the-export", ["plan.md"]);
    await deleteTask(bed.module, { taskId: documentTaskId(2), at: AT });

    await expect(announcements.counts()).resolves.toMatchObject({
      tasks: 1,
      documents: 1,
    });
  });

  it("leaves out the comments of a deleted task, its threads still live", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    const path = ".verdikt/tasks/ship-the-export/plan.md";
    await writeCommentThread(bed.commands, {
      threadId: commentId(10),
      taskId: documentTaskId(1),
      path,
      commentIds: [commentId(11)],
    });
    await writeCommentThread(bed.commands, {
      threadId: commentId(20),
      taskId: documentTaskId(2),
      path,
      commentIds: [commentId(21), commentId(22)],
    });
    await deleteTask(bed.module, { taskId: documentTaskId(2), at: AT });

    await expect(announcements.counts()).resolves.toMatchObject({
      tasks: 1,
      comments: 1,
    });
  });

  it("fails when a task folder cannot be read, rather than count nothing", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    writeDocuments("fix-the-login", ["plan.md"]);
    bed.disk.failReads(true);

    await expect(announcements.counts()).rejects.toThrow(
      "the fake disk refuses to read",
    );
  });

  it("counts an archived task by the task folder documents its kept copy holds", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    writeDocuments("fix-the-login", ["plan.md", "notes.txt"]);
    bed.disk.writeFile({
      path: `${bed.worktreeOf("fix-the-login")}/docs/outside.md`,
      content: "# Outside",
    });
    const worktrees = bed.module.get(WorktreeService);
    await worktrees.keepDocuments({
      taskId: documentTaskId(1),
      paths: [".verdikt/tasks/fix-the-login", "docs/outside.md"],
    });
    writeDocuments("fix-the-login", ["written-after.md"]);
    await archiveTask(bed.module, { taskId: documentTaskId(1), at: AT });

    await expect(announcements.counts()).resolves.toMatchObject({
      tasks: 1,
      documents: 3,
    });
  });

  it("counts an archived task with no kept copy yet by its task folder", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    writeDocuments("fix-the-login", ["plan.md"]);
    await archiveTask(bed.module, { taskId: documentTaskId(1), at: AT });

    await expect(announcements.counts()).resolves.toMatchObject({
      tasks: 1,
      documents: 2,
    });
  });
});
