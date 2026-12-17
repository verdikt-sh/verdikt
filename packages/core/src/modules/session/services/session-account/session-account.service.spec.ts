import { join } from "node:path";

import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { SessionAccountService } from "@repo/core/modules/session/services/session-account/session-account.service";
import {
  bootClaudeAccounts,
  choiceSource,
  CLAUDE_ACCOUNT_ROOT,
  type ClaudeAccountBed,
} from "@repo/core/test-utils/claude-account-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SESSION = { id: "session-1", taskId: "task-1" };
const ON_DEFAULT = { choice: { kind: "default" }, level: "default" };

describe("SessionAccountService", () => {
  let bed: ClaudeAccountBed;
  let accounts: SessionAccountService;

  beforeEach(async () => {
    bed = await bootClaudeAccounts();
    accounts = new SessionAccountService(bed.module.get(ClaudeAccountService));
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("knows no account for a session until its start is kept", async () => {
    await expect(accounts.starting(SESSION)).resolves.toStrictEqual({});
    expect(accounts.accountOf(SESSION.id)).toBeNull();

    accounts.kept(SESSION.id);

    expect(accounts.accountOf(SESSION.id)).toStrictEqual(ON_DEFAULT);
  });

  it("keeps nothing for a start it never resolved", () => {
    accounts.kept(SESSION.id);

    expect(accounts.accountOf(SESSION.id)).toBeNull();
  });

  it("forgets a start not kept yet, so a later keep finds nothing", async () => {
    await accounts.starting(SESSION);

    accounts.forgotten(SESSION.id);
    accounts.kept(SESSION.id);

    expect(accounts.accountOf(SESSION.id)).toBeNull();
  });

  it("names the sessions starting or running on an added account, none on another", async ({
    onTestFinished: onTeardown,
  }) => {
    const task = choiceSource("task");
    const chosen = await bootClaudeAccounts({ sources: [task] });
    onTeardown(() => chosen.module.close());
    const claudeAccounts = chosen.module.get(ClaudeAccountService);
    const onAccount = new SessionAccountService(claudeAccounts);
    const { id } = await claudeAccounts.add({ name: "Work" });
    await claudeAccounts.cancelSignIn({ accountId: id });
    chosen.auth.answer(join(CLAUDE_ACCOUNT_ROOT, id), {
      kind: "read",
      loggedIn: true,
      email: null,
      plan: null,
    });
    task.answer({ kind: "added", accountId: id });
    await onAccount.starting({ id: "running", taskId: "task-1" });
    onAccount.kept("running");
    await onAccount.starting({ id: "starting", taskId: "task-1" });
    task.answer(null);
    await onAccount.starting({ id: "on-default", taskId: "task-2" });
    onAccount.kept("on-default");

    expect(onAccount.sessionsOn(id).toSorted()).toStrictEqual([
      "running",
      "starting",
    ]);
    expect(onAccount.sessionsOn("another")).toStrictEqual([]);
  });
});
