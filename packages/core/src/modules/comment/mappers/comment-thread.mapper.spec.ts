import { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-14T10:00:00.000Z");
const AUTHOR = {
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000a1",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000a2",
};
const SOMEONE_ELSE = "0190a3c2-7b1e-7c00-8000-0000000000a3";

function opened(): CommentThreadAggregate {
  const thread = CommentThreadAggregate.open({
    writtenWith: null,
    id: "0190a3c2-7b1e-7c00-8000-0000000000b1",
    taskId: "0190a3c2-7b1e-7c00-8000-0000000000c1",
    path: "docs/plan.md",
    anchor: { unit: "list-item", exact: "ship it", prefix: "", suffix: null },
    comment: { id: "0190a3c2-7b1e-7c00-8000-0000000000b2", body: "When?" },
    author: AUTHOR,
    at: AT,
  });
  thread.reply({
    writtenWith: null,
    id: "0190a3c2-7b1e-7c00-8000-0000000000b3",
    body: "Friday.",
    author: { orgId: AUTHOR.orgId, owner: SOMEONE_ELSE },
    at: AT,
  });
  return thread;
}

describe("CommentThreadMapper", () => {
  const mapper = new CommentThreadMapper();

  it("stores the anchor as versioned JSON", () => {
    expect(mapper.toPersistence(opened()).thread.anchor_json).toBe(
      '{"v":1,"value":{"unit":"list-item","exact":"ship it","prefix":"","suffix":null}}',
    );
  });

  it("names the current author's comments and calls an author the directory does not know Unknown", () => {
    const response = mapper.toResponse(opened(), {
      author: { id: AUTHOR.owner, orgId: AUTHOR.orgId, name: "Alex Martin" },
      memberNames: new Map([[AUTHOR.owner, "Alex from the directory"]]),
    });

    expect(response.comments.map((comment) => comment.author)).toEqual([
      { id: AUTHOR.owner, name: "Alex Martin" },
      { id: SOMEONE_ELSE, name: "Unknown" },
    ]);
    expect(response.anchor).toEqual({
      unit: "list-item",
      exact: "ship it",
      prefix: "",
      suffix: null,
    });
  });

  it("names another member's comments after the member directory", () => {
    const response = mapper.toResponse(opened(), {
      author: { id: AUTHOR.owner, orgId: AUTHOR.orgId, name: "Alex Martin" },
      memberNames: new Map([[SOMEONE_ELSE, "Sam Rivera"]]),
    });

    expect(response.comments.map((comment) => comment.author)).toEqual([
      { id: AUTHOR.owner, name: "Alex Martin" },
      { id: SOMEONE_ELSE, name: "Sam Rivera" },
    ]);
  });
  it("keeps a pulled thread and comment whose visibility it does not know, reads them as private and writes them back unchanged", () => {
    const remote = {
      owner: AUTHOR.owner,
      visibility: "team",
      createdAt: AT.toISOString(),
      updatedAt: AT.toISOString(),
      deletedAt: null,
    };
    const thread = mapper.threadFromRemote({
      orgId: AUTHOR.orgId,
      row: {
        ...remote,
        id: "0190a3c2-7b1e-7c00-8000-0000000000b1",
        taskId: "0190a3c2-7b1e-7c00-8000-0000000000c1",
        path: "docs/plan.md",
        anchor: {
          unit: "list-item",
          exact: "ship it",
          prefix: "",
          suffix: null,
        },
        resolvedAt: null,
        resolvedBy: null,
      },
    });
    const pulled = mapper.commentFromRemote({
      orgId: AUTHOR.orgId,
      row: {
        ...remote,
        id: "0190a3c2-7b1e-7c00-8000-0000000000b2",
        threadId: "0190a3c2-7b1e-7c00-8000-0000000000b1",
        body: "When?",
        editedAt: null,
      },
    });
    if (thread === null || pulled === null) {
      throw new Error("the pulled rows were skipped");
    }
    const stored = mapper.toPersistence(
      mapper.withComments(thread, [pulled.comment]),
    );

    expect([thread.visibility, pulled.comment.visibility]).toEqual([
      "private",
      "private",
    ]);
    expect(stored.thread.visibility).toBe("team");
    expect(stored.comments.map((comment) => comment.visibility)).toEqual([
      "team",
    ]);
  });
});
