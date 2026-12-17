import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { LevelAnswer } from "@repo/core/modules/claude-account/domain/claude-account.types";
import { AccountResolutionDomainService } from "@repo/core/modules/claude-account/domain/services/account-resolution/account-resolution.domain-service";
import { describe, expect, it } from "vitest";

const WORK = { kind: "added", accountId: "work" } as const;
const PERSONAL = { kind: "added", accountId: "personal" } as const;
const DEFAULT = { kind: "default" } as const;

describe("AccountResolutionDomainService", () => {
  const resolution = new AccountResolutionDomainService();

  it("takes the first answer in the order session, task, space, default, whatever order the answers come in", () => {
    const answers: LevelAnswer[] = [
      { level: "default", choice: DEFAULT },
      { level: "space", choice: PERSONAL },
      { level: "task", choice: WORK },
      { level: "session", choice: null },
    ];

    expect(resolution.resolved(answers)).toStrictEqual({
      choice: WORK,
      level: "task",
    });
  });

  it("lets a default account chosen for the session beat an added account chosen for the task", () => {
    expect(
      resolution.resolved([
        { level: "task", choice: WORK },
        { level: "session", choice: DEFAULT },
      ]),
    ).toStrictEqual({ choice: DEFAULT, level: "session" });
  });

  it("skips the levels that choose nothing", () => {
    expect(
      resolution.resolved([
        { level: "session", choice: null },
        { level: "task", choice: null },
        { level: "space", choice: PERSONAL },
        { level: "default", choice: DEFAULT },
      ]),
    ).toStrictEqual({ choice: PERSONAL, level: "space" });
  });

  it("answers the default account at the default level with the default source alone", () => {
    expect(
      resolution.resolved([{ level: "default", choice: DEFAULT }]),
    ).toStrictEqual({ choice: DEFAULT, level: "default" });
  });

  it("refuses answers in which no level chooses, since the default source always chooses", () => {
    expect(() =>
      resolution.resolved([{ level: "session", choice: null }]),
    ).toThrow(ArgumentInvalidException);
  });
});
