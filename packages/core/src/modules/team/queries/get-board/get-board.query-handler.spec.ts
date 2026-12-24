import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TaskService } from "@repo/core/modules/task/task.service";
import { GetBoardQuery } from "@repo/core/modules/team/queries/get-board/get-board.query";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootTeam,
  connectTeam,
  pullTheirs,
  TEAM_ME,
  type TeamBed,
  THEIR_OWNER,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CREATED = "2026-11-01T09:00:00.000Z";
const EDITED = "2026-11-03T09:00:00.000Z";

describe("GetBoardQueryHandler, on SQLite", () => {
  let directory: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-get-board-"));
    bed = await bootTeam({ directory });
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("starts from the members of the directory, me first, and a card per task with its documents, open threads and last change", async () => {
    await connectTeam(bed);
    await pullTheirs(bed, {
      tasks: [theirTask(1), theirTask(2), theirTask(3, { archivedAt: EDITED })],
      documents: [
        theirDocument(1),
        theirDocument(2, { path: "notes.md", updatedAt: CREATED }),
      ],
    });
    await bed.createTask({ index: 1, title: "Fix the login" });
    await writeCommentThread(bed.commands, {
      threadId: "0193f5a0-7c1e-7e00-8000-000000000001",
      taskId: theirTaskId(1),
      path: "plan.md",
      commentIds: ["0193f5a0-7c1e-7f00-8000-000000000001"],
    });

    const board = await bed.queries.execute(new GetBoardQuery());

    expect(board.members).toEqual([
      { id: TEAM_ME, name: "Alex", you: true },
      { id: THEIR_OWNER, name: "Grace", you: false },
    ]);
    expect(
      board.cards.toSorted((left, right) =>
        left.taskId.localeCompare(right.taskId),
      ),
    ).toEqual([
      {
        taskId: documentTaskId(1),
        memberId: TEAM_ME,
        title: expect.any(String),
        documents: 0,
        openComments: 0,
        changedAt: expect.any(Date),
        activity: {
          flow: null,
          sessions: 1,
          working: 0,
          needsInput: 0,
          failed: 0,
          unread: 0,
        },
      },
      {
        taskId: theirTaskId(1),
        memberId: THEIR_OWNER,
        title: "Their task 1",
        documents: 2,
        openComments: 1,
        changedAt: new Date(EDITED),
        activity: null,
      },
      {
        taskId: theirTaskId(2),
        memberId: THEIR_OWNER,
        title: "Their task 2",
        documents: 0,
        openComments: 0,
        changedAt: new Date(CREATED),
        activity: null,
      },
    ]);
  });

  it("leaves out my Personal tasks, which the organisation never sees", async () => {
    await bed.createTask({ index: 1, title: "Buy the milk" });
    await connectTeam(bed);
    await bed.createTask({ index: 2, title: "Fix the login" });

    const board = await bed.queries.execute(new GetBoardQuery());

    expect(board.cards.map(({ taskId }) => taskId)).toEqual([
      documentTaskId(2),
    ]);
  });

  it("dates my task with no document by its creation", async () => {
    await connectTeam(bed);
    await bed.createTask({ index: 1, title: "Fix the login" });
    const [summary] = await bed.module.get(TaskService).summaries();

    const board = await bed.queries.execute(new GetBoardQuery());

    expect(board.cards).toEqual([
      {
        taskId: documentTaskId(1),
        memberId: TEAM_ME,
        title: "Fix the login",
        documents: 0,
        openComments: 0,
        changedAt: summary?.createdAt,
        activity: {
          flow: null,
          sessions: 1,
          working: 0,
          needsInput: 0,
          failed: 0,
          unread: 0,
        },
      },
    ]);
  });

  it("names me from my session when the directory does not list me", async () => {
    await bed.connect();

    const board = await bed.queries.execute(new GetBoardQuery());

    expect(board.members).toEqual([{ id: TEAM_ME, name: "You", you: true }]);
  });
});
