import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import {
  SessionLockNotReadyException,
  SessionMemberTaskGoneException,
  SessionTaskPutDownException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import { describe, expect, it } from "vitest";

const builder = new SessionStartDomainService();

describe("SessionStartDomainService.lockedFolderOf", () => {
  it("locks nothing for a task of this member", () => {
    expect(builder.lockedFolderOf("task-1", { kind: "none" })).toBeNull();
  });

  it("locks the task folder of a picked-up task", () => {
    expect(
      builder.lockedFolderOf("task-1", { kind: "folder", folder: "/work/a" }),
    ).toBe("/work/a");
  });

  it("refuses a picked-up task whose folder is not known yet, rather than start it unlocked", () => {
    expect(() =>
      builder.lockedFolderOf("task-1", { kind: "folder", folder: null }),
    ).toThrow(SessionLockNotReadyException);
  });

  it.each([
    { reason: "put-down", refusal: SessionTaskPutDownException },
    { reason: "archived", refusal: SessionMemberTaskGoneException },
    { reason: "gone", refusal: SessionMemberTaskGoneException },
  ] as const)(
    "refuses a task that is $reason, before it reads its folder",
    ({ reason, refusal }) => {
      const lock = { kind: "refused", reason } as const;

      expect(() => builder.lockedFolderOf("task-1", lock)).toThrow(refusal);
      expect(() => {
        builder.refuseIfRefused("task-1", lock);
      }).toThrow(refusal);
    },
  );

  it.each([{ kind: "none" }, { kind: "folder", folder: null }] as const)(
    "refuses nothing yet for the lock $kind",
    (lock) => {
      expect(() => {
        builder.refuseIfRefused("task-1", lock);
      }).not.toThrow();
    },
  );
});
