import { describe, expect, it } from "vitest";

import { hostContract } from "./index.js";
import {
  boardChangeSchema,
  boardSchema,
  memberDocumentPathInputSchema,
  memberDocumentPathSchema,
  memberTaskViewSchema,
  readMemberDocumentInputSchema,
  sharedFoldersSchema,
  startMemberSessionInputSchema,
} from "./team.contract.js";

const CARD = {
  taskId: "0193f5a0-7c1e-7a00-8000-000000000001",
  memberId: "0190a3c2-7b1e-7c00-8000-0000000000e2",
  title: "Their task",
  documents: 2,
  openComments: 1,
  changedAt: "2026-11-03T09:00:00.000Z",
};

const TASK = {
  task: {
    taskId: CARD.taskId,
    title: "Their task",
    repoName: "verdikt",
    repoRemote: "github.com/verdikt-sh/verdikt",
    branch: null,
    createdAt: "2026-11-01T09:00:00.000Z",
    archivedAt: null,
  },
  member: { id: CARD.memberId, name: "Grace" },
  documents: [
    {
      id: "0193f5a0-7c1e-7d00-8000-000000000001",
      path: "plan.md",
      size: 12,
      updatedAt: "2026-11-03T09:00:00.000Z",
      openComments: 1,
      title: null,
      excerpt: null,
    },
  ],
  next: 4,
};

describe("teamContract", () => {
  it("is mounted on the host contract as team, with its board, its task, their streams, the content of a document, the path of its copy and the sessions started from a member task", () => {
    expect(Object.keys(hostContract.team)).toEqual([
      "board",
      "watchBoard",
      "task",
      "watchTask",
      "readDocument",
      "documentPath",
      "startSession",
      "sharedFolders",
    ]);
  });

  it("reads a document of a member's task by its task and its path, never by an empty or overlong path", () => {
    const input = { taskId: CARD.taskId, path: "plan.md" };

    expect(readMemberDocumentInputSchema.parse(input)).toEqual(input);
    expect(
      readMemberDocumentInputSchema.safeParse({ ...input, path: "" }).success,
    ).toBe(false);
    expect(
      readMemberDocumentInputSchema.safeParse({
        ...input,
        path: "a".repeat(1025),
      }).success,
    ).toBe(false);
  });

  it("asks the path of a copy by a task id and a path, and answers a path or none", () => {
    const input = { taskId: CARD.taskId, path: "repo/notes/plan.md" };

    expect(memberDocumentPathInputSchema.parse(input)).toEqual(input);
    expect(
      memberDocumentPathInputSchema.safeParse({ ...input, taskId: "t1" })
        .success,
    ).toBe(false);
    expect(
      memberDocumentPathInputSchema.safeParse({ ...input, path: "" }).success,
    ).toBe(false);
    expect(memberDocumentPathSchema.parse({ path: null })).toEqual({
      path: null,
    });
    expect(
      memberDocumentPathSchema.safeParse({ path: "/a", extra: 1 }).success,
    ).toBe(false);
  });

  it("takes a board and a change of the board, members sent or not", () => {
    const members = [{ id: CARD.memberId, name: "Grace", you: false }];

    expect(boardSchema.parse({ members, cards: [CARD], next: 3 })).toEqual({
      members,
      cards: [CARD],
      next: 3,
    });
    expect(
      boardChangeSchema.parse({
        members: null,
        cards: [],
        removed: [CARD.taskId],
        next: 4,
      }),
    ).toMatchObject({ members: null, removed: [CARD.taskId] });
  });

  it("refuses a card with a field it does not name or a date that is not one", () => {
    expect(
      boardSchema.safeParse({
        members: [],
        cards: [{ ...CARD, extra: true }],
        next: 0,
      }).success,
    ).toBe(false);
    expect(
      boardSchema.safeParse({
        members: [],
        cards: [{ ...CARD, changedAt: "yesterday" }],
        next: 0,
      }).success,
    ).toBe(false);
  });

  it("takes the task of a member, or null when there is none", () => {
    expect(memberTaskViewSchema.parse(TASK)).toEqual(TASK);
    expect(memberTaskViewSchema.parse(null)).toBeNull();
    expect(
      memberTaskViewSchema.safeParse({ ...TASK, documents: [{}] }).success,
    ).toBe(false);
  });

  it("starts a session as a new task of mine from a member task it names", () => {
    const start = {
      id: "01890a5d-ac96-774b-bcce-b302099a8059",
      prompt: "Read their plan",
      repoId: "01890a5d-ac96-774b-bcce-b302099a8060",
      session: {
        id: "01890a5d-ac96-774b-bcce-b302099a8057",
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      },
      memberTaskId: "0193f5a0-7c1e-7a00-8000-000000000001",
    };

    expect(startMemberSessionInputSchema.parse(start)).toEqual(start);
    expect(
      startMemberSessionInputSchema.safeParse({ ...start, memberTaskId: "" })
        .success,
    ).toBe(false);
  });

  it("lists my tasks started from a member task, with no field it does not name", () => {
    const folders = {
      folders: [
        {
          taskId: "01890a5d-ac96-774b-bcce-b302099a8059",
          memberTaskId: "0193f5a0-7c1e-7a00-8000-000000000001",
          memberName: "Grace",
        },
      ],
    };

    expect(sharedFoldersSchema.parse(folders)).toEqual(folders);
    expect(
      sharedFoldersSchema.safeParse({
        folders: [{ ...folders.folders[0], path: ".verdikt/shared/x" }],
      }).success,
    ).toBe(false);
  });
});
