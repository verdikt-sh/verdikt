import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { CommentAnchorVO } from "@repo/core/modules/comment/domain/comment-thread/comment-anchor.vo";
import {
  CommentThreadAggregate,
  type OpenCommentThreadInput,
} from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import {
  CommentDocumentRefusedException,
  CommentNotFoundException,
  CommentNotTheAuthorException,
} from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { describe, expect, it } from "vitest";

const OPENED = new Date("2026-11-14T10:00:00.000Z");
const REPLIED = new Date("2026-11-14T11:00:00.000Z");
const AUTHOR = {
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000a1",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000a2",
};
const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000b1";
const FIRST_ID = "0190a3c2-7b1e-7c00-8000-0000000000b2";
const REPLY_ID = "0190a3c2-7b1e-7c00-8000-0000000000b3";
const EDITED = new Date("2026-11-14T12:00:00.000Z");
const REOPENED = new Date("2026-11-14T13:00:00.000Z");
const SOMEONE_ELSE = "0190a3c2-7b1e-7c00-8000-0000000000a3";
const MAPPER = new CommentThreadMapper();

function reloaded(thread: CommentThreadAggregate): CommentThreadAggregate {
  return MAPPER.toDomain(MAPPER.toPersistence(thread));
}

function opening(
  input: Partial<OpenCommentThreadInput> = {},
): OpenCommentThreadInput {
  return {
    writtenWith: null,
    id: THREAD_ID,
    taskId: "0190a3c2-7b1e-7c00-8000-0000000000c1",
    path: "docs/plan.md",
    anchor: { unit: "block", exact: "the plan", prefix: null, suffix: "." },
    comment: { id: FIRST_ID, body: "Is this still true?" },
    author: AUTHOR,
    at: OPENED,
    ...input,
  };
}

describe("CommentThreadAggregate", () => {
  it("opens a thread on a passage with its first comment, written by the author", () => {
    const thread = CommentThreadAggregate.open(opening());

    expect([
      thread.orgId,
      thread.owner,
      thread.visibility,
      thread.path,
      thread.anchor.exact,
      thread.resolvedAt,
      thread.resolvedBy,
      thread.deletedAt,
      thread.createdAt,
    ]).toEqual([
      AUTHOR.orgId,
      AUTHOR.owner,
      "organization",
      "docs/plan.md",
      "the plan",
      null,
      null,
      null,
      OPENED,
    ]);
    expect(
      thread.comments.map((comment) => [
        comment.id,
        comment.owner,
        comment.orgId,
        comment.visibility,
        comment.body,
        comment.editedAt,
        comment.deletedAt,
        comment.createdAt,
      ]),
    ).toEqual([
      [
        FIRST_ID,
        AUTHOR.owner,
        AUTHOR.orgId,
        "organization",
        "Is this still true?",
        null,
        null,
        OPENED,
      ],
    ]);
  });

  it.each(["docs/plan.html", "docs/plan.md.txt", "README"])(
    "refuses to open a thread on %s, which is not a Markdown document",
    (path) => {
      expect(() => CommentThreadAggregate.open(opening({ path }))).toThrow(
        CommentDocumentRefusedException,
      );
    },
  );

  it("opens a thread on a Markdown document whatever the case of its extension", () => {
    expect(
      CommentThreadAggregate.open(opening({ path: "NOTES.MD" })).path,
    ).toBe("NOTES.MD");
  });

  it("refuses an anchor that quotes no text", () => {
    expect(
      () =>
        new CommentAnchorVO({
          unit: "block",
          exact: "",
          prefix: null,
          suffix: null,
        }),
    ).toThrow(ArgumentInvalidException);
  });

  it("marks a new thread and its first comment as changed", () => {
    const thread = CommentThreadAggregate.open(opening());

    expect([...thread.changed]).toEqual([THREAD_ID, FIRST_ID]);
  });

  it("adds a reply at the end, marks only the reply as changed and leaves the thread as it was", () => {
    const mapper = new CommentThreadMapper();
    const thread = mapper.toDomain(
      mapper.toPersistence(CommentThreadAggregate.open(opening())),
    );
    expect([...thread.changed]).toEqual([]);

    thread.reply({
      writtenWith: null,
      id: REPLY_ID,
      body: "Yes.",
      author: AUTHOR,
      at: REPLIED,
    });

    expect(thread.comments.map((comment) => comment.id)).toEqual([
      FIRST_ID,
      REPLY_ID,
    ]);
    expect([...thread.changed]).toEqual([REPLY_ID]);
    expect(thread.updatedAt).toEqual(OPENED);
  });

  it("does nothing for a reply it already holds", () => {
    const thread = CommentThreadAggregate.open(opening());

    thread.reply({
      writtenWith: null,
      id: FIRST_ID,
      body: "Again",
      author: AUTHOR,
      at: REPLIED,
    });

    expect(thread.comments.map((comment) => comment.body)).toEqual([
      "Is this still true?",
    ]);
  });

  it("shows a deleted comment only while a later comment of its thread is there", () => {
    const mapper = new CommentThreadMapper();
    const stored = mapper.toPersistence(CommentThreadAggregate.open(opening()));
    const [first] = stored.comments;
    if (first === undefined) {
      throw new Error("the thread holds no comment");
    }
    const deleted = { ...first, body: "", deleted_at: REPLIED };
    const live = { ...first, id: REPLY_ID, body: "Still here" };
    const lastDeleted = {
      ...live,
      id: "0190a3c2-7b1e-7c00-8000-0000000000b4",
      body: "",
      deleted_at: REPLIED,
    };

    const thread = mapper.toDomain({
      thread: stored.thread,
      comments: [deleted, live, lastDeleted],
    });

    expect(
      thread.shownComments.map((comment) => [comment.id, comment.deleted]),
    ).toEqual([
      [FIRST_ID, true],
      [REPLY_ID, false],
    ]);
  });

  it("edits its author's comment, keeps when it was written and marks only that comment as changed", () => {
    const thread = reloaded(CommentThreadAggregate.open(opening()));

    thread.editComment({
      writtenWith: null,
      commentId: FIRST_ID,
      body: "Is this still right?",
      by: AUTHOR.owner,
      at: EDITED,
    });

    const [first] = thread.comments;
    expect([
      first?.body,
      first?.editedAt,
      first?.createdAt,
      first?.updatedAt,
    ]).toEqual(["Is this still right?", EDITED, OPENED, EDITED]);
    expect([...thread.changed]).toEqual([FIRST_ID]);
    expect(thread.updatedAt).toEqual(OPENED);
  });

  it("refuses to edit or delete a comment someone else wrote", () => {
    const thread = CommentThreadAggregate.open(opening());

    expect(() =>
      thread.editComment({
        writtenWith: null,
        commentId: FIRST_ID,
        body: "Mine now",
        by: SOMEONE_ELSE,
        at: EDITED,
      }),
    ).toThrow(CommentNotTheAuthorException);
    expect(() =>
      thread.deleteComment({
        commentId: FIRST_ID,
        by: SOMEONE_ELSE,
        at: EDITED,
      }),
    ).toThrow(CommentNotTheAuthorException);
  });

  it("refuses to edit or delete a comment it does not hold or that is deleted", () => {
    const thread = CommentThreadAggregate.open(opening());
    thread.reply({
      writtenWith: null,
      id: REPLY_ID,
      body: "Yes.",
      author: AUTHOR,
      at: REPLIED,
    });
    thread.deleteComment({ commentId: FIRST_ID, by: AUTHOR.owner, at: EDITED });

    expect(() =>
      thread.editComment({
        writtenWith: null,
        commentId: FIRST_ID,
        body: "Back",
        by: AUTHOR.owner,
        at: EDITED,
      }),
    ).toThrow(CommentNotFoundException);
    expect(() =>
      thread.deleteComment({
        commentId: FIRST_ID,
        by: AUTHOR.owner,
        at: EDITED,
      }),
    ).toThrow(CommentNotFoundException);
    expect(() =>
      thread.editComment({
        writtenWith: null,
        commentId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
        body: "Hello?",
        by: AUTHOR.owner,
        at: EDITED,
      }),
    ).toThrow(CommentNotFoundException);
  });

  it("is emptied once every comment it holds is deleted, and not while its comments are still to come", () => {
    const thread = CommentThreadAggregate.open(opening());

    expect([
      new CommentThreadMapper().withComments(thread, []).emptied,
      thread.emptied,
    ]).toEqual([false, false]);

    thread.deleteComment({ commentId: FIRST_ID, by: AUTHOR.owner, at: EDITED });

    expect(thread.emptied).toBe(true);
  });

  it("deletes the thread with its only comment", () => {
    const thread = reloaded(CommentThreadAggregate.open(opening()));

    thread.deleteComment({ commentId: FIRST_ID, by: AUTHOR.owner, at: EDITED });

    const [first] = thread.comments;
    expect([first?.deletedAt, first?.body]).toEqual([EDITED, ""]);
    expect([thread.deletedAt, thread.updatedAt]).toEqual([EDITED, EDITED]);
    expect(thread.removed).toBe(true);
    expect([...thread.changed]).toEqual([FIRST_ID, THREAD_ID]);
  });

  it("shows a deleted comment emptied while a reply follows it, and hides it once the reply is deleted too", () => {
    const thread = reloaded(CommentThreadAggregate.open(opening()));
    const later = "0190a3c2-7b1e-7c00-8000-0000000000b4";
    thread.reply({
      writtenWith: null,
      id: REPLY_ID,
      body: "Yes.",
      author: AUTHOR,
      at: REPLIED,
    });
    thread.reply({
      writtenWith: null,
      id: later,
      body: "Sure?",
      author: AUTHOR,
      at: REPLIED,
    });

    thread.deleteComment({ commentId: REPLY_ID, by: AUTHOR.owner, at: EDITED });

    expect(
      thread.shownComments.map((comment) => [
        comment.id,
        comment.body,
        comment.deleted,
      ]),
    ).toEqual([
      [FIRST_ID, "Is this still true?", false],
      [REPLY_ID, "", true],
      [later, "Sure?", false],
    ]);
    expect([thread.deletedAt, thread.removed]).toEqual([null, false]);

    thread.deleteComment({ commentId: later, by: AUTHOR.owner, at: EDITED });

    expect(thread.shownComments.map((comment) => comment.id)).toEqual([
      FIRST_ID,
    ]);
    expect([thread.deletedAt, thread.updatedAt]).toEqual([null, OPENED]);
  });

  it("resolves a thread for whoever resolves it, and a second resolve changes nothing", () => {
    const thread = reloaded(CommentThreadAggregate.open(opening()));

    thread.resolve(SOMEONE_ELSE, EDITED);
    const once = [...thread.changed];
    const later = reloaded(thread);
    later.resolve(AUTHOR.owner, REOPENED);

    expect(once).toEqual([THREAD_ID]);
    expect([thread.resolvedAt, thread.resolvedBy, thread.updatedAt]).toEqual([
      EDITED,
      SOMEONE_ELSE,
      EDITED,
    ]);
    expect([later.resolvedAt, later.resolvedBy, later.updatedAt]).toEqual([
      EDITED,
      SOMEONE_ELSE,
      EDITED,
    ]);
    expect([...later.changed]).toEqual([]);
  });

  it("reopens a resolved thread, and a second reopen changes nothing", () => {
    const thread = reloaded(CommentThreadAggregate.open(opening()));
    thread.reopen(EDITED);
    expect([...thread.changed]).toEqual([]);
    thread.resolve(AUTHOR.owner, EDITED);
    const resolved = reloaded(thread);

    resolved.reopen(REOPENED);
    const once = [...resolved.changed];
    const later = reloaded(resolved);
    later.reopen(new Date("2026-11-14T14:00:00.000Z"));

    expect(once).toEqual([THREAD_ID]);
    expect([
      resolved.resolvedAt,
      resolved.resolvedBy,
      resolved.updatedAt,
    ]).toEqual([null, null, REOPENED]);
    expect([later.updatedAt, [...later.changed]]).toEqual([REOPENED, []]);
  });

  describe("the AI that wrote the words shown", () => {
    const AUTHOR_ID = "marie";

    function writtenBy(writtenWith: string | null): CommentThreadAggregate {
      return CommentThreadAggregate.open({
        id: "thread",
        taskId: "task",
        path: "plan.md",
        anchor: {
          unit: "block",
          exact: "the plan",
          prefix: null,
          suffix: null,
        },
        comment: { id: "comment", body: "Is this true?" },
        writtenWith,
        author: { orgId: "org", owner: AUTHOR_ID },
        at: new Date("2026-11-14T10:00:00.000Z"),
      });
    }

    function edited(
      thread: CommentThreadAggregate,
      change: { body: string; writtenWith: string | null },
    ): string | null | undefined {
      thread.editComment({
        ...change,
        commentId: "comment",
        by: AUTHOR_ID,
        at: EDITED,
      });
      return thread.comments[0]?.writtenWith;
    }

    it("goes with a person's edit, and comes with an agent's", () => {
      expect(
        edited(writtenBy("Claude"), { body: "No.", writtenWith: null }),
      ).toBeNull();
      expect(
        edited(writtenBy(null), { body: "No.", writtenWith: "Codex" }),
      ).toBe("Codex");
    });

    it("stays while the words do", () => {
      expect(
        edited(writtenBy("Claude"), {
          body: "Is this true?",
          writtenWith: null,
        }),
      ).toBe("Claude");
    });

    it("goes with a deleted comment", () => {
      const thread = writtenBy("Claude");
      thread.deleteComment({ commentId: "comment", by: AUTHOR_ID, at: EDITED });
      expect(thread.comments[0]?.writtenWith).toBeNull();
    });
  });
});
