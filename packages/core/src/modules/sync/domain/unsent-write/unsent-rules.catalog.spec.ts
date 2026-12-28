import {
  isIgnored,
  UNSENT_RULES,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-rules.catalog";
import { UNSENT_REASONS } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import { describe, expect, it } from "vitest";

describe("the rules of the unsent writes", () => {
  it("shows at once exactly the reasons a retry alone cannot settle", () => {
    const atOnce = UNSENT_REASONS.filter(
      (reason) => UNSENT_RULES[reason].shown === "at-once",
    );
    const alone = UNSENT_REASONS.filter((reason) =>
      ["soon", "slowly"].includes(UNSENT_RULES[reason].retry),
    );

    expect(atOnce).toEqual(
      UNSENT_REASONS.filter((reason) => !alone.includes(reason)),
    );
    expect(atOnce).toEqual([
      "not-owner",
      "not-understood",
      "invalid",
      "too-large",
      "overtaken",
    ]);
  });

  it.each([
    {
      write: "a deletion under a parent the server never had",
      refused: { name: "task.save", reason: "parent-missing", deletes: true },
      ignored: true,
    },
    {
      write: "a comment whose thread is not there",
      refused: {
        name: "comment.save",
        reason: "parent-missing",
        deletes: false,
      },
      ignored: false,
    },
    {
      write: "a resolution of a thread that is another member's",
      refused: {
        name: "commentThread.resolve",
        reason: "not-owner",
        deletes: false,
      },
      ignored: true,
    },
    {
      write: "a resolution of a thread nobody holds any more",
      refused: {
        name: "commentThread.resolve",
        reason: "parent-missing",
        deletes: false,
      },
      ignored: true,
    },
    {
      write: "a resolution of a thread this device still holds",
      refused: {
        name: "commentThread.resolve",
        reason: "parent-missing",
        deletes: false,
        parentHere: true,
      },
      ignored: false,
    },
    {
      write: "a resolution the server failed on",
      refused: {
        name: "commentThread.resolve",
        reason: "server-error",
        deletes: false,
      },
      ignored: false,
    },
    {
      write: "a deletion of another member's row",
      refused: { name: "comment.save", reason: "not-owner", deletes: true },
      ignored: false,
    },
  ] as const)("ignores $write: $ignored", ({ refused, ignored }) => {
    expect(isIgnored(refused)).toBe(ignored);
  });

  it("doubts only the writes whose answer never came or came as an error", () => {
    expect(
      UNSENT_REASONS.filter((reason) => UNSENT_RULES[reason].mayBeReceived),
    ).toEqual(["server-error", "timeout"]);
  });
});
