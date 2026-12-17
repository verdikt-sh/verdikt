import { ClaudeAccountResolverService } from "@repo/core/modules/claude-account/services/account-resolver/claude-account-resolver.service";
import {
  bootClaudeAccounts,
  choiceSource,
  type ClaudeAccountBed,
} from "@repo/core/test-utils/claude-account-testing";
import { afterEach, describe, expect, it } from "vitest";

const START = { sessionId: "session-1", taskId: "task-1" };
const WORK = { kind: "added", accountId: "work" } as const;

describe("ClaudeAccountResolverService", () => {
  let bed: ClaudeAccountBed;

  afterEach(async () => {
    await bed.module.close();
  });

  it("answers the default account at the default level with the default source alone", async () => {
    bed = await bootClaudeAccounts();

    await expect(
      bed.module.get(ClaudeAccountResolverService).resolve(START),
    ).resolves.toStrictEqual({ choice: { kind: "default" }, level: "default" });
  });

  it("asks every registered source about the start and keeps the first level that chooses", async () => {
    const space = choiceSource("space", { kind: "default" });
    const task = choiceSource("task", WORK);
    const session = choiceSource("session", null);
    bed = await bootClaudeAccounts({ sources: [space, task, session] });

    await expect(
      bed.module.get(ClaudeAccountResolverService).resolve(START),
    ).resolves.toStrictEqual({ choice: WORK, level: "task" });
    expect(session.asked).toStrictEqual([START]);
  });
});
