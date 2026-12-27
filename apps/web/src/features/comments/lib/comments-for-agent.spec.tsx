import type { Comment, CommentThread } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import { commentsForAgent } from "~/features/comments/lib/comments-for-agent";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const AT = "2026-11-16T10:00:00.000Z";
const THOMAS = {
  id: "0190a4c0-0000-7000-a000-000000000001",
  name: "Thomas Martin",
};
const LEA = { id: "0190a4c0-0000-7000-a000-000000000002", name: "Léa" };
const NONE: ReadonlySet<string> = new Set();

function comment(
  [id, body]: [number, string],
  { author = THOMAS, deleted = false } = {},
): Comment {
  return {
    writtenWith: null,
    id: `0190a4c0-0000-7000-b000-${String(id).padStart(12, "0")}`,
    author,
    body,
    createdAt: AT,
    editedAt: null,
    deleted,
  };
}

function thread(
  [id, exact]: [number, string],
  comments: readonly Comment[],
): CommentThread {
  return {
    id: `0190a4c0-0000-7000-c000-${String(id).padStart(12, "0")}`,
    taskId: TASK_ID,
    path: "docs/plan.md",
    anchor: { unit: "block", exact, prefix: null, suffix: null },
    createdAt: AT,
    resolvedAt: null,
    comments: [...comments],
  };
}

describe("commentsForAgent", () => {
  it("names the AI that wrote a comment of a discussion", () => {
    const text = commentsForAgent({
      path: "plan.md",
      threads: [
        thread(
          [1, "the plan"],
          [
            { ...comment([1, "Which day?"]), writtenWith: "Codex" },
            comment([2, "Friday"], { author: LEA }),
          ],
        ),
      ],
      outdated: NONE,
    });

    expect(text).toContain("Thomas via Codex: Which day?\nLéa: Friday");
  });

  it("writes one thread of one comment without a name", () => {
    const text = commentsForAgent({
      path: "docs/plan.md",
      threads: [
        thread(
          [1, "Redis keeps the sessions."],
          [comment([1, "Why not Postgres?"])],
        ),
      ],
      outdated: NONE,
    });

    expect(text).toBe(
      "A comment on docs/plan.md:\n\n> Redis keeps the sessions.\nWhy not Postgres?\n",
    );
  });

  it("counts the threads and separates them by a blank line", () => {
    const text = commentsForAgent({
      path: "docs/plan.md",
      threads: [
        thread([1, "One."], [comment([1, "First."])]),
        thread([2, "Two."], [comment([2, "Second."])]),
        thread([3, "Three."], [comment([3, "Third."])]),
        thread([4, "Four."], [comment([4, "Fourth."])]),
      ],
      outdated: NONE,
    });

    expect(text).toBe(
      "4 comments on docs/plan.md:\n\n> One.\nFirst.\n\n> Two.\nSecond.\n\n> Three.\nThird.\n\n> Four.\nFourth.\n",
    );
  });

  it("names the first name of each author when a thread has more than one comment", () => {
    const text = commentsForAgent({
      path: "docs/plan.md",
      threads: [
        thread(
          [1, "Redis keeps the sessions."],
          [
            comment([1, "Why not Postgres?"]),
            comment([2, "Postgres is already there."], { author: LEA }),
          ],
        ),
      ],
      outdated: NONE,
    });

    expect(text).toBe(
      "A comment on docs/plan.md:\n\n> Redis keeps the sessions.\nThomas: Why not Postgres?\nLéa: Postgres is already there.\n",
    );
  });

  it("leaves a deleted comment out but keeps the names of the others", () => {
    const text = commentsForAgent({
      path: "docs/plan.md",
      threads: [
        thread(
          [1, "Redis keeps the sessions."],
          [
            comment([1, ""], { deleted: true }),
            comment([2, "Postgres is already there."], { author: LEA }),
          ],
        ),
      ],
      outdated: NONE,
    });

    expect(text).toBe(
      "A comment on docs/plan.md:\n\n> Redis keeps the sessions.\nLéa: Postgres is already there.\n",
    );
  });

  it("keeps an empty line after the quote of a thread whose comments are all deleted", () => {
    const gone = thread(
      [1, "Redis keeps the sessions."],
      [
        comment([1, ""], { deleted: true }),
        comment([2, ""], { author: LEA, deleted: true }),
      ],
    );

    const text = commentsForAgent({
      path: "docs/plan.md",
      threads: [gone, thread([2, "Two."], [comment([3, "Second."])])],
      outdated: new Set([gone.id]),
    });

    expect(text).toBe(
      "2 comments on docs/plan.md:\n\n> Redis keeps the sessions.\n(this passage has changed since the comment)\n\n\n> Two.\nSecond.\n",
    );
  });

  it("quotes every line of a quote on several lines", () => {
    const text = commentsForAgent({
      path: "docs/plan.md",
      threads: [
        thread(
          [1, "First line\r\nSecond line\rThird line"],
          [comment([1, "Too long."])],
        ),
      ],
      outdated: NONE,
    });

    expect(text).toBe(
      "A comment on docs/plan.md:\n\n> First line\n> Second line\n> Third line\nToo long.\n",
    );
  });

  it("says when the passage has changed since the comment", () => {
    const changed = thread(
      [1, "Redis keeps the sessions."],
      [comment([1, "Why not Postgres?"])],
    );

    const text = commentsForAgent({
      path: "docs/plan.md",
      threads: [changed],
      outdated: new Set([changed.id]),
    });

    expect(text).toBe(
      "A comment on docs/plan.md:\n\n> Redis keeps the sessions.\n(this passage has changed since the comment)\nWhy not Postgres?\n",
    );
  });

  it("turns a CR in a body into a line feed", () => {
    const text = commentsForAgent({
      path: "docs/plan.md",
      threads: [thread([1, "Quote."], [comment([1, "One\r\nTwo\rThree"])])],
      outdated: NONE,
    });

    expect(text).toBe(
      "A comment on docs/plan.md:\n\n> Quote.\nOne\nTwo\nThree\n",
    );
  });

  it("shows an escape and an eight-bit CSI as a visible mark", () => {
    const text = commentsForAgent({
      path: "docs/plan.md",
      threads: [
        thread([1, "Quote\u009B201~"], [comment([1, "End\u001B[201~ now"])]),
      ],
      outdated: NONE,
    });

    expect(text).toBe(
      "A comment on docs/plan.md:\n\n> Quote␛201~\nEnd␛[201~ now\n",
    );
  });

  it("ends with a line feed", () => {
    const text = commentsForAgent({
      path: "a.md",
      threads: [thread([1, "Quote."], [comment([1, "Body."])])],
      outdated: NONE,
    });

    expect(text.endsWith("Body.\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
  });
});
