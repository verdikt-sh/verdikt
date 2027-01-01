import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { GetMemberTaskQuery } from "@repo/core/modules/team/queries/get-member-task/get-member-task.query";
import type { GetMemberTaskResponseDto } from "@repo/core/modules/team/queries/get-member-task/get-member-task.response.dto";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import {
  bootTeam,
  connectTeam,
  pullTheirs,
  type TeamBed,
  THEIR_OWNER,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CREATED = "2026-11-01T09:00:00.000Z";
const EDITED = "2026-11-03T09:00:00.000Z";

describe("GetMemberTaskQueryHandler, on SQLite", () => {
  let directory: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-task-"));
    bed = await bootTeam({ directory });
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function memberTask(
    taskId: string,
  ): Promise<GetMemberTaskResponseDto | null> {
    return bed.queries.execute(new GetMemberTaskQuery({ taskId }));
  }

  it("answers the task of a member with its member and its documents, each with its open threads", async () => {
    await connectTeam(bed);
    await pullTheirs(bed, {
      tasks: [theirTask(1, { branch: "feat/theirs" })],
      documents: [
        theirDocument(1, { size: 40 }),
        theirDocument(2, { path: "notes.md", updatedAt: CREATED }),
      ],
    });
    await writeCommentThread(bed.commands, {
      threadId: "0193f5a0-7c1e-7e00-8000-000000000001",
      taskId: theirTaskId(1),
      path: "plan.md",
      commentIds: ["0193f5a0-7c1e-7f00-8000-000000000001"],
    });

    await expect(memberTask(theirTaskId(1))).resolves.toEqual({
      task: {
        taskId: theirTaskId(1),
        title: "Their task 1",
        repoName: "verdikt",
        repoRemote: null,
        branch: "feat/theirs",
        state: "on",
        createdAt: new Date(CREATED),
        archivedAt: null,
      },
      member: { id: THEIR_OWNER, name: "Grace" },
      activity: null,
      documents: [
        {
          id: theirDocument(2).id,
          path: "notes.md",
          kind: "markdown",
          size: 12,
          updatedAt: new Date(CREATED),
          openComments: 0,
          contentHash: "hash-plan",
          title: null,
          excerpt: null,
          keeping: {
            isAway: true,
            isLoading: expect.any(Boolean),
            keptUntil: null,
            isPinned: false,
          },
        },
        {
          id: theirDocument(1).id,
          path: "plan.md",
          kind: "markdown",
          size: 40,
          updatedAt: new Date(EDITED),
          openComments: 1,
          contentHash: "hash-plan",
          title: null,
          excerpt: null,
          keeping: {
            isAway: true,
            isLoading: expect.any(Boolean),
            keptUntil: null,
            isPinned: false,
          },
        },
      ],
      next: 0,
    });
  });

  it("keeps answering a task archived inside the sync window", async () => {
    await connectTeam(bed);
    bed.clock.set(new Date("2026-11-10T09:00:00.000Z"));
    await pullTheirs(bed, { tasks: [theirTask(1, { archivedAt: EDITED })] });

    await expect(memberTask(theirTaskId(1))).resolves.toMatchObject({
      task: { archivedAt: new Date(EDITED) },
    });
  });

  it("answers null for a task it does not hold, and when the app is solo", async () => {
    await expect(memberTask(theirTaskId(1))).resolves.toBeNull();
    await connectTeam(bed);
    await expect(memberTask(theirTaskId(9))).resolves.toBeNull();
  });
});
