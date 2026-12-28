import { ListTaskCommentThreadsQuery } from "@repo/core/modules/comment/queries/list-task-comment-threads/list-task-comment-threads.query";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  bootComments,
  COMMENT_TASK_ID,
  createTaskOwnedBy,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OTHER_TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000c9";
const THIRD_TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000c8";
const ORG_ID = "0193f5a0-7c1e-7a00-8000-000000000001";

function id(last: number): string {
  return `0190a3c2-7b1e-7c00-8000-0000000001${String(last).padStart(2, "0")}`;
}

describe("ListTaskCommentThreadsQueryHandler", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootComments();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function threadsOf(taskIds: string[]) {
    const { threads } = await bed.queries.execute(
      new ListTaskCommentThreadsQuery({ taskIds }),
    );
    return threads;
  }

  it("reads the threads of the tasks it is given, and of no other", async () => {
    for (const [index, taskId] of [
      COMMENT_TASK_ID,
      OTHER_TASK_ID,
      THIRD_TASK_ID,
    ].entries()) {
      await writeCommentThread(bed.commands, {
        threadId: id(index + 1),
        taskId,
        path: "plan.md",
        commentIds: [id(index + 11), id(index + 21)],
      });
    }

    const threads = await threadsOf([COMMENT_TASK_ID, OTHER_TASK_ID]);

    expect(
      threads.map(({ id: threadId, taskId, comments }) => [
        threadId,
        taskId,
        comments.length,
      ]),
    ).toEqual([
      [id(1), COMMENT_TASK_ID, 2],
      [id(2), OTHER_TASK_ID, 2],
    ]);
    await expect(threadsOf([])).resolves.toEqual([]);
  });

  it("names each author in the organisation of their task", async () => {
    await bed.module.get(PreferenceService).attachOrganisation({
      orgId: ORG_ID,
      owner: "0193f5a0-7c1e-7a00-8000-0000000000aa",
    });
    await createTaskOwnedBy(bed, { taskId: OTHER_TASK_ID, orgId: ORG_ID });
    for (const [index, taskId] of [COMMENT_TASK_ID, OTHER_TASK_ID].entries()) {
      await writeCommentThread(bed.commands, {
        threadId: id(index + 1),
        taskId,
        path: "plan.md",
        commentIds: [id(index + 11)],
      });
    }
    const memberNames = vi.spyOn(bed.module.get(ServerService), "memberNames");

    await threadsOf([COMMENT_TASK_ID, OTHER_TASK_ID]);

    expect(memberNames.mock.calls.flat()).toHaveLength(2);
    expect(memberNames.mock.calls.flat()).toContain(ORG_ID);
  });
});
