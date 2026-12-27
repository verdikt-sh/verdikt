import { CreateCommentThreadCommand } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import { ListCommentThreadsQuery } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.query";
import { CoreTeamModule } from "@repo/core/modules/team/team.module";
import { TeamService } from "@repo/core/modules/team/team.service";
import {
  bootComments,
  COMMENT_TASK_ID,
} from "@repo/core/test-utils/comment-testing";
import { testDatabaseKind } from "@repo/core/test-utils/database-under-test";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("ListCommentThreadsQueryHandler", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootComments({ imports: [CoreTeamModule] });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("answers no thread for a document nobody commented on", async () => {
    await expect(
      bed.queries.execute(
        new ListCommentThreadsQuery({
          taskId: COMMENT_TASK_ID,
          path: "README.md",
        }),
      ),
    ).resolves.toEqual({ threads: [] });
  });

  it("lists the threads of one document in the order they were opened", async () => {
    const ids = [
      "0190a3c2-7b1e-7c00-8000-0000000000b1",
      "0190a3c2-7b1e-7c00-8000-0000000000b3",
    ];
    for (const [index, id] of ids.entries()) {
      await bed.commands.execute(
        new CreateCommentThreadCommand({
          writtenWith: null,
          id,
          taskId: COMMENT_TASK_ID,
          path: "docs/plan.md",
          anchor: {
            unit: "block",
            exact: `passage ${index}`,
            prefix: null,
            suffix: null,
          },
          comment: {
            id: `0190a3c2-7b1e-7c00-8000-00000000010${index}`,
            body: "Why?",
          },
        }),
      );
    }

    const { threads } = await bed.queries.execute(
      new ListCommentThreadsQuery({
        taskId: COMMENT_TASK_ID,
        path: "docs/plan.md",
      }),
    );

    expect(threads.map((thread) => thread.id)).toEqual(ids);

    const whole = await bed.queries.execute(
      new ListCommentThreadsQuery({ taskId: COMMENT_TASK_ID, path: null }),
    );
    expect(whole.threads.map((thread) => thread.id)).toEqual(ids);
  });

  it.runIf(testDatabaseKind() === "sqlite")(
    "reads back a thread opened on a colleague's task, known only from the team's mirror",
    async () => {
      const memberTaskId = "0190a3c2-7b1e-7c00-8000-0000000000d1";
      await bed.module.get(TeamService).applyRemote({
        orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
        tasks: [
          {
            id: memberTaskId,
            owner: "grace",
            visibility: "organization",
            createdAt: "2026-11-01T09:00:00.000Z",
            updatedAt: "2026-11-02T09:00:00.000Z",
            deletedAt: null,
            title: "SSO for the console",
            repoName: "verdikt",
            branch: "grace/sso",
            position: 1,
            state: "doing",
            pinned: false,
            archivedAt: null,
            archivedDocuments: null,
          },
        ],
        documents: [],
      });
      const id = "0190a3c2-7b1e-7c00-8000-0000000000b9";
      await bed.commands.execute(
        new CreateCommentThreadCommand({
          writtenWith: null,
          id,
          taskId: memberTaskId,
          path: "plan.md",
          anchor: { unit: "block", exact: "SSO", prefix: null, suffix: null },
          comment: { id: "0190a3c2-7b1e-7c00-8000-000000000109", body: "Why?" },
        }),
      );

      const { threads } = await bed.queries.execute(
        new ListCommentThreadsQuery({ taskId: memberTaskId, path: "plan.md" }),
      );

      expect(threads.map((thread) => thread.id)).toEqual([id]);
    },
  );
});
