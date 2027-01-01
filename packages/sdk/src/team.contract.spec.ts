import { describe, expect, it } from "vitest";

import { hostContract } from "./index.js";
import {
  cardSchema,
  boardChangeSchema,
  boardSchema,
  memberDocumentPathInputSchema,
  memberDocumentPathSchema,
  pickUpRepoInputSchema,
  pickUpRepoSchema,
  memberTaskViewSchema,
  pickUpInputSchema,
  readMemberDocumentInputSchema,
  warmedTaskSchema,
  warmTaskInputSchema,
} from "./team.contract.js";

const CARD = {
  taskId: "0193f5a0-7c1e-7a00-8000-000000000001",
  memberId: "0190a3c2-7b1e-7c00-8000-0000000000e2",
  title: "Their task",
  documents: {
    count: 2,
    awayBytes: 2048,
    isLoading: false,
    keptUntil: "2026-11-10T09:00:00.000Z",
    isPinned: false,
  },
  changedAt: "2026-11-03T09:00:00.000Z",
  activity: null,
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
  activity: null,
  documents: [
    {
      id: "0193f5a0-7c1e-7d00-8000-000000000001",
      path: "plan.md",
      kind: "markdown",
      size: 12,
      updatedAt: "2026-11-03T09:00:00.000Z",
      openComments: 1,
      title: null,
      excerpt: null,
      keeping: {
        isAway: true,
        isLoading: false,
        keptUntil: null,
        isPinned: false,
      },
    },
  ],
  next: 4,
};

describe("teamContract", () => {
  it("is mounted on the host contract as team, with its board, its task, their streams, the warming of a task, the content of a document, its bytes, the path of its copy, the repository a member task would be picked up in, the pick up of a member task and its put down", () => {
    expect(Object.keys(hostContract.team)).toEqual([
      "board",
      "watchBoard",
      "task",
      "watchTask",
      "warmTask",
      "readDocument",
      "readDocumentBytes",
      "documentPath",
      "pickUpRepo",
      "pickUp",
      "putDown",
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

  it("warms a task by its id, and answers what came and what stays away", () => {
    expect(warmTaskInputSchema.safeParse({ taskId: "t1" }).success).toBe(false);
    expect(warmedTaskSchema.parse({ downloaded: 2, away: 1 })).toEqual({
      downloaded: 2,
      away: 1,
    });
  });

  it("refuses a document neither here, loading nor away", () => {
    const [document] = TASK.documents;

    expect(
      memberTaskViewSchema.safeParse({
        ...TASK,
        documents: [
          { ...document, keeping: { ...document?.keeping, isAway: "gone" } },
        ],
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

  it("asks the repository of a pick up by a task id, and answers a repository or none, and whether it is settled", () => {
    expect(pickUpRepoInputSchema.parse({ taskId: CARD.taskId })).toEqual({
      taskId: CARD.taskId,
    });
    expect(pickUpRepoInputSchema.safeParse({ taskId: "t1" }).success).toBe(
      false,
    );
    const found = { repo: { id: "r1", name: "verdikt" }, settled: true };
    const none = { repo: null, settled: false };
    expect(pickUpRepoSchema.parse(found)).toEqual(found);
    expect(pickUpRepoSchema.parse(none)).toEqual(none);
    expect(
      pickUpRepoSchema.safeParse({
        ...found,
        repo: { ...found.repo, root: "/a" },
      }).success,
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

  it("takes a card's activity, its flow named or not, and refuses a negative count", () => {
    const activity = {
      flow: {
        name: "ship",
        personal: false,
        status: "running",
        step: "review",
        round: 1,
        index: 4,
        count: 8,
        paused: false,
      },
      sessions: 3,
      working: 1,
      needsInput: 0,
      failed: 0,
      unread: 1,
    };
    const card = { ...CARD, activity };

    expect(cardSchema.parse(card)).toEqual(card);
    expect(
      cardSchema.parse({
        ...CARD,
        activity: {
          ...activity,
          flow: { ...activity.flow, name: null, step: null, personal: true },
        },
      }).activity?.flow?.name,
    ).toBeNull();
    expect(
      cardSchema.safeParse({ ...CARD, activity: { ...activity, working: -1 } })
        .success,
    ).toBe(false);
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

  it("takes the task of a member, each document with its kind, or null when there is none", () => {
    const [plan] = TASK.documents;
    const shot = { ...plan, path: "shot.png", kind: "image" };

    expect(memberTaskViewSchema.parse(TASK)).toEqual(TASK);
    expect(
      memberTaskViewSchema.parse({ ...TASK, documents: [shot] })?.documents,
    ).toEqual([shot]);
    expect(memberTaskViewSchema.parse(null)).toBeNull();
    expect(
      memberTaskViewSchema.safeParse({ ...TASK, documents: [{}] }).success,
    ).toBe(false);
    expect(
      memberTaskViewSchema.safeParse({
        ...TASK,
        documents: [{ ...plan, kind: "nope" }],
      }).success,
    ).toBe(false);
  });

  it("picks up a member task by its id, in a repository it names or in the one Verdikt finds", () => {
    const found = { taskId: CARD.taskId, repoId: null };
    const chosen = { taskId: CARD.taskId, repoId: "repo-1" };

    expect(pickUpInputSchema.parse(found)).toEqual(found);
    expect(pickUpInputSchema.parse(chosen)).toEqual(chosen);
    expect(
      pickUpInputSchema.safeParse({ ...found, taskId: "their-task" }).success,
    ).toBe(false);
    expect(
      pickUpInputSchema.safeParse({ ...found, memberTaskId: CARD.taskId })
        .success,
    ).toBe(false);
  });
});
