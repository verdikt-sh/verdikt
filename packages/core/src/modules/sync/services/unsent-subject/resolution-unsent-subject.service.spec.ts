import { CommentService } from "@repo/core/modules/comment/comment.service";
import { ResolutionUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/resolution-unsent-subject.service";
import {
  bootComments,
  COMMENT_TASK_ID,
  pullTheirThread,
} from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const GONE = "0190a3c2-7b1e-7c00-8000-000000010002";
const updatedAt = "2026-11-14T10:00:00.000Z";

describe("ResolutionUnsentSubjectService", () => {
  let bed: TaskCreationBed;
  let subjects: ResolutionUnsentSubjectService;

  beforeEach(async () => {
    bed = await bootComments();
    const comments = bed.module.get(CommentService);
    subjects = new ResolutionUnsentSubjectService(comments);
    await pullTheirThread(bed.module, {
      orgId: "org-1",
      owner: "alex",
      threadId: THREAD,
      taskId: COMMENT_TASK_ID,
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("names a resolution by the passage of the thread, and still describes one whose thread is gone", async () => {
    const described = await subjects.describe([
      { args: { id: THREAD, updatedAt }, revision: 1 },
      { args: { id: GONE, updatedAt }, revision: 1 },
    ]);

    expect(described.get(THREAD)).toEqual({
      kind: "resolution",
      taskId: COMMENT_TASK_ID,
      title: "the plan",
      path: "plan.md",
      threadId: THREAD,
      copies: false,
    });
    expect(
      subjects.parentOf({ args: { id: THREAD, updatedAt }, revision: 1 }),
    ).toEqual({ name: "commentThread.save", rowId: THREAD });
    expect(described.get(GONE)).toMatchObject({ taskId: null, title: "" });
    await expect(subjects.textOf()).resolves.toBeNull();
  });
});
