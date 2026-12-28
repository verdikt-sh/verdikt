import { CommentAnchorVO } from "@repo/core/modules/comment/domain/comment-thread/comment-anchor.vo";
import { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import { CommentEntity } from "@repo/core/modules/comment/domain/comment-thread/comment/comment.entity";
import {
  CommentArrivalDomainService,
  type ThreadArrivals,
} from "@repo/core/modules/comment/domain/services/comment-arrival/comment-arrival.domain-service";
import { describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const ME = "0190a3c2-7b1e-7c00-8000-0000000000e1";
const GRACE = "0190a3c2-7b1e-7c00-8000-0000000000e2";
const ALAN = "0190a3c2-7b1e-7c00-8000-0000000000e3";
const TASK = "0190a3c2-7b1e-7c00-8000-0000000000c1";
const THREAD = "0190a3c2-7b1e-7c00-8000-000000000010";
const PATH = ".verdikt/tasks/rate-limit/plan.md";

function at(minute: number): Date {
  return new Date(Date.UTC(2026, 10, 23, 10, minute));
}

function comment({
  id,
  owner,
  minute,
  editedAt = null,
  deletedAt = null,
}: {
  id: string;
  owner: string;
  minute: number;
  editedAt?: Date | null;
  deletedAt?: Date | null;
}): CommentEntity {
  return new CommentEntity({
    id,
    props: {
      writtenWith: null,
      orgId: ORG,
      owner,
      visibility: "organization",
      body: `said by ${id}`,
      editedAt,
      deletedAt,
    },
    createdAt: at(minute),
    updatedAt: at(minute),
  });
}

function thread(
  owner: string,
  {
    comments = [],
    deletedAt = null,
    resolvedAt = null,
  }: {
    comments?: CommentEntity[];
    deletedAt?: Date | null;
    resolvedAt?: Date | null;
  } = {},
): CommentThreadAggregate {
  return new CommentThreadAggregate({
    id: THREAD,
    props: {
      orgId: ORG,
      owner,
      visibility: "organization",
      taskId: TASK,
      path: PATH,
      anchor: new CommentAnchorVO({
        unit: "block",
        exact: "the plan",
        prefix: null,
        suffix: null,
      }),
      resolvedAt,
      resolvedBy: resolvedAt === null ? null : owner,
      deletedAt,
      comments,
    },
    createdAt: at(0),
    updatedAt: at(0),
  });
}

function arrivalsOf(input: Partial<ThreadArrivals>): unknown[] {
  return new CommentArrivalDomainService()
    .arrivals({
      thread: thread(GRACE),
      stored: null,
      pulled: [],
      me: ME,
      documentMine: true,
      ...input,
    })
    .map(({ commentId, isReply, iWroteInThread, seq }) => ({
      commentId,
      isReply,
      iWroteInThread,
      seq,
    }));
}

describe("CommentArrivalDomainService", () => {
  it("gives the first comment of a new thread as an arrival that is no reply, with all it needs to be shown", () => {
    const arrivals = new CommentArrivalDomainService().arrivals({
      thread: thread(GRACE),
      stored: null,
      pulled: [
        { comment: comment({ id: "c1", owner: GRACE, minute: 1 }), seq: 7 },
      ],
      me: ME,
      documentMine: true,
    });

    expect(arrivals).toEqual([
      {
        commentId: "c1",
        threadId: THREAD,
        taskId: TASK,
        path: PATH,
        author: GRACE,
        body: "said by c1",
        writtenWith: null,
        isReply: false,
        iWroteInThread: false,
        documentMine: true,
        memberTask: false,
        seq: 7,
      },
    ]);
  });

  it("gives a reply to a thread I wrote in, on a member's task", () => {
    const stored = thread(GRACE, {
      comments: [
        comment({ id: "c1", owner: GRACE, minute: 1 }),
        comment({ id: "c2", owner: ME, minute: 2 }),
      ],
    });

    const [arrival] = new CommentArrivalDomainService().arrivals({
      thread: stored,
      stored,
      pulled: [
        { comment: comment({ id: "c3", owner: GRACE, minute: 3 }), seq: 9 },
      ],
      me: ME,
      documentMine: false,
    });

    expect(arrival).toMatchObject({
      isReply: true,
      iWroteInThread: true,
      documentMine: false,
      memberTask: true,
    });
  });

  it("counts a thread I opened as one I wrote in, even once my comment is gone from it", () => {
    const stored = thread(ME, {
      comments: [comment({ id: "c1", owner: GRACE, minute: 1 })],
    });

    expect(
      arrivalsOf({
        thread: stored,
        stored,
        pulled: [
          { comment: comment({ id: "c2", owner: GRACE, minute: 2 }), seq: 3 },
        ],
      }),
    ).toEqual([
      { commentId: "c2", isReply: true, iWroteInThread: true, seq: 3 },
    ]);
  });

  it("leaves out a comment this device already has, so a replayed page says nothing again (Orca #47759)", () => {
    const stored = thread(GRACE, {
      comments: [comment({ id: "c1", owner: GRACE, minute: 1 })],
    });

    expect(
      arrivalsOf({
        thread: stored,
        stored,
        pulled: [
          { comment: comment({ id: "c1", owner: GRACE, minute: 1 }), seq: 4 },
        ],
      }),
    ).toEqual([]);
  });

  it("leaves out my own comments and deleted ones", () => {
    expect(
      arrivalsOf({
        pulled: [
          { comment: comment({ id: "c1", owner: ME, minute: 1 }), seq: 1 },
          {
            comment: comment({
              id: "c2",
              owner: GRACE,
              minute: 2,
              deletedAt: at(5),
            }),
            seq: 2,
          },
          { comment: comment({ id: "c4", owner: ALAN, minute: 4 }), seq: 4 },
        ],
      }),
    ).toEqual([
      { commentId: "c4", isReply: true, iWroteInThread: true, seq: 4 },
    ]);
  });

  it("says nothing of an edit to a comment this device already has", () => {
    const stored = thread(GRACE, {
      comments: [comment({ id: "c1", owner: GRACE, minute: 1 })],
    });

    expect(
      arrivalsOf({
        thread: stored,
        stored,
        pulled: [
          {
            comment: comment({
              id: "c1",
              owner: GRACE,
              minute: 1,
              editedAt: at(4),
            }),
            seq: 5,
          },
        ],
      }),
    ).toEqual([]);
  });

  it("gives a new comment its author edited before this device pulled it", () => {
    expect(
      arrivalsOf({
        pulled: [
          {
            comment: comment({
              id: "c1",
              owner: ALAN,
              minute: 1,
              editedAt: at(2),
            }),
            seq: 1,
          },
        ],
      }),
    ).toEqual([
      { commentId: "c1", isReply: false, iWroteInThread: false, seq: 1 },
    ]);
  });

  it("gives a reply in a resolved thread", () => {
    const stored = thread(GRACE, {
      comments: [comment({ id: "c1", owner: GRACE, minute: 1 })],
      resolvedAt: at(2),
    });

    expect(
      arrivalsOf({
        thread: stored,
        stored,
        pulled: [
          { comment: comment({ id: "c2", owner: ALAN, minute: 3 }), seq: 6 },
        ],
      }),
    ).toEqual([
      { commentId: "c2", isReply: true, iWroteInThread: false, seq: 6 },
    ]);
  });

  it("takes the comment written first as the one that opened the thread, whatever the order the server numbered them", () => {
    expect(
      arrivalsOf({
        pulled: [
          { comment: comment({ id: "c1", owner: ALAN, minute: 5 }), seq: 1 },
          { comment: comment({ id: "c3", owner: GRACE, minute: 2 }), seq: 2 },
          { comment: comment({ id: "c2", owner: GRACE, minute: 2 }), seq: 3 },
        ],
      }),
    ).toEqual([
      { commentId: "c1", isReply: true, iWroteInThread: false, seq: 1 },
      { commentId: "c3", isReply: true, iWroteInThread: false, seq: 2 },
      { commentId: "c2", isReply: false, iWroteInThread: false, seq: 3 },
    ]);
  });

  it("takes a comment this device already has as the one that opened the thread, even deleted or pulled again", () => {
    const first = comment({
      id: "c1",
      owner: GRACE,
      minute: 1,
      deletedAt: at(2),
    });
    const stored = thread(GRACE, { comments: [first] });

    expect(
      arrivalsOf({
        thread: stored,
        stored,
        pulled: [
          { comment: first, seq: 8 },
          { comment: comment({ id: "c2", owner: ALAN, minute: 3 }), seq: 9 },
        ],
      }),
    ).toEqual([
      { commentId: "c2", isReply: true, iWroteInThread: false, seq: 9 },
    ]);
  });

  it("gives nothing for a deleted thread", () => {
    expect(
      arrivalsOf({
        thread: thread(GRACE, { deletedAt: at(9) }),
        pulled: [
          { comment: comment({ id: "c1", owner: GRACE, minute: 1 }), seq: 1 },
        ],
      }),
    ).toEqual([]);
  });
});
