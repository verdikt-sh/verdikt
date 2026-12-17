import { join } from "node:path";

import { ArgumentNotProvidedException } from "@repo/core/libs/exceptions/exception";
import {
  ClaudeAccountService,
  type ClaudeAccountView,
} from "@repo/core/modules/claude-account/claude-account.service";
import type { SignInChange } from "@repo/core/modules/claude-account/domain/claude-account.types";
import {
  ClaudeAccountNotFoundException,
  ClaudeAccountSignInNotRunningException,
  ClaudeAccountSignOutFailedException,
  ClaudeAccountUnavailableException,
} from "@repo/core/modules/claude-account/domain/claude-account/claude-account.exceptions";
import {
  bootClaudeAccounts,
  choiceSource,
  CLAUDE_ACCOUNT_HOME,
  CLAUDE_ACCOUNT_ROOT,
  CLAUDE_CODE_NOT_EXECUTABLE,
  SIGN_IN_CODE,
  type ClaudeAccountBed,
  type ClaudeAccountBedOptions,
  type FakeChoiceSource,
} from "@repo/core/test-utils/claude-account-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

async function changesOf(
  changes: AsyncIterable<SignInChange>,
): Promise<SignInChange[]> {
  const seen: SignInChange[] = [];
  for await (const change of changes) {
    seen.push(change);
  }
  return seen;
}

const EMAIL = "test@verdikt.invalid";
const UNKNOWN = "0193f5a0-7c1e-7a00-8000-0000000000ff";

const DEFAULT_ROW = {
  id: "default",
  kind: "default",
  name: null,
  state: "not-read",
  email: null,
  plan: null,
};

async function addedSignedOut(
  accounts: ClaudeAccountService,
  name: string,
): Promise<ClaudeAccountView> {
  const added = await accounts.add({ name });
  await accounts.cancelSignIn({ accountId: added.id });
  return { ...added, state: "signed-out" };
}

describe("ClaudeAccountService", () => {
  let bed: ClaudeAccountBed;

  async function boot(
    options: ClaudeAccountBedOptions = {},
  ): Promise<ClaudeAccountService> {
    bed = await bootClaudeAccounts(options);
    return bed.module.get(ClaudeAccountService);
  }

  afterEach(async () => {
    vi.useRealTimers();
    await bed.module.close();
  });

  it("lists the default account alone, first, and never reads it", async () => {
    const accounts = await boot();

    await expect(accounts.list()).resolves.toStrictEqual([DEFAULT_ROW]);
    expect(bed.auth.asked).toStrictEqual([]);
  });

  it("adds a Claude account in a folder of its own, signing in, linked to Claude Code's own folder", async () => {
    const accounts = await boot();
    bed.folders.putFolder(join(CLAUDE_ACCOUNT_HOME, ".claude", "skills"));
    bed.folders.putFile(
      join(CLAUDE_ACCOUNT_HOME, ".claude.json"),
      JSON.stringify({ oauthAccount: { emailAddress: EMAIL }, theme: "dark" }),
    );

    const added = await accounts.add({ name: " Work " });

    const folder = join(CLAUDE_ACCOUNT_ROOT, added.id);
    expect(added).toStrictEqual({
      id: added.id,
      kind: "added",
      name: "Work",
      state: "signing-in",
      email: null,
      plan: null,
    });
    expect(bed.folders.linkOf(join(folder, "skills"))).toBe(
      join(CLAUDE_ACCOUNT_HOME, ".claude", "skills"),
    );
    expect(
      JSON.parse(bed.folders.textOf(join(folder, ".claude.json")) ?? "null"),
    ).toStrictEqual({ theme: "dark" });
  });

  it("takes Claude Code's own folder from CLAUDE_CONFIG_DIR when the agent environment sets it", async () => {
    const accounts = await boot({
      launchEnv: { CLAUDE_CONFIG_DIR: "/config/claude" },
    });
    bed.folders.putFolder("/config/claude/agents");
    bed.folders.putFile(
      "/config/claude/.claude.json",
      JSON.stringify({ numStartups: 2 }),
    );

    const added = await accounts.add({ name: "Work" });

    const folder = join(CLAUDE_ACCOUNT_ROOT, added.id);
    expect(bed.folders.linkOf(join(folder, "agents"))).toBe(
      "/config/claude/agents",
    );
    expect(
      JSON.parse(bed.folders.textOf(join(folder, ".claude.json")) ?? "null"),
    ).toStrictEqual({ numStartups: 2 });
  });

  it("refuses to add a Claude account with a blank name", async () => {
    const accounts = await boot();

    await expect(accounts.add({ name: "  " })).rejects.toThrow(
      ArgumentNotProvidedException,
    );
    await expect(accounts.list()).resolves.toStrictEqual([DEFAULT_ROW]);
  });

  it("lists the added accounts after the default one, in the order added, each with the state its folder reads", async () => {
    const accounts = await boot();
    const work = await addedSignedOut(accounts, "Work");
    bed.clock.advance(1000);
    const personal = await addedSignedOut(accounts, "Personal");
    bed.auth.answer(join(CLAUDE_ACCOUNT_ROOT, work.id), {
      kind: "read",
      loggedIn: true,
      email: EMAIL,
      plan: "max",
    });

    const listed = await accounts.list();

    expect(listed).toStrictEqual([
      DEFAULT_ROW,
      {
        id: work.id,
        kind: "added",
        name: "Work",
        state: "signed-in",
        email: EMAIL,
        plan: "max",
      },
      {
        id: personal.id,
        kind: "added",
        name: "Personal",
        state: "signed-out",
        email: null,
        plan: null,
      },
    ]);
    expect(
      bed.auth.asked.map((asked) => asked.folder).toSorted(),
    ).toStrictEqual(
      [
        join(CLAUDE_ACCOUNT_ROOT, work.id),
        join(CLAUDE_ACCOUNT_ROOT, personal.id),
      ].toSorted(),
    );
    expect(bed.auth.asked[0]?.executable).toBe("/usr/bin/claude");
  });

  it("shows unknown for an account whose status cannot be read", async () => {
    const accounts = await boot();
    const work = await addedSignedOut(accounts, "Work");
    bed.auth.answer(join(CLAUDE_ACCOUNT_ROOT, work.id), {
      kind: "unreadable",
    });

    const listed = await accounts.list();

    expect(listed[1]?.state).toBe("unknown");
  });

  it("shows unknown for every added account while Claude Code is not installed", async () => {
    const accounts = await boot();
    await addedSignedOut(accounts, "Work");
    bed.claudeCode.replace(CLAUDE_CODE_NOT_EXECUTABLE);

    const listed = await accounts.list();

    expect(listed.map((account) => account.state)).toStrictEqual([
      "not-read",
      "unknown",
    ]);
    expect(bed.auth.asked).toStrictEqual([]);
  });

  it("shows signed out, without reading it, an account whose folder is gone", async () => {
    const accounts = await boot();
    const work = await addedSignedOut(accounts, "Work");
    const personal = await addedSignedOut(accounts, "Personal");
    bed.folders.forget(join(CLAUDE_ACCOUNT_ROOT, work.id));

    const listed = await accounts.list();

    expect(listed[1]?.state).toBe("signed-out");
    expect(bed.auth.asked.map((asked) => asked.folder)).toStrictEqual([
      join(CLAUDE_ACCOUNT_ROOT, personal.id),
    ]);
  });

  it("renames an added account and keeps its folder", async () => {
    const accounts = await boot();
    const work = await addedSignedOut(accounts, "Work");

    const renamed = await accounts.rename({
      accountId: work.id,
      name: "Client",
    });

    expect(renamed).toStrictEqual({ ...work, name: "Client" });
    await expect(accounts.list()).resolves.toStrictEqual([
      DEFAULT_ROW,
      { ...work, name: "Client" },
    ]);
  });

  it("refuses to rename the default account or one it does not hold", async () => {
    const accounts = await boot();

    await expect(
      accounts.rename({ accountId: "default", name: "Mine" }),
    ).rejects.toThrow(ClaudeAccountNotFoundException);
    await expect(
      accounts.rename({ accountId: UNKNOWN, name: "Mine" }),
    ).rejects.toThrow(ClaudeAccountNotFoundException);
  });

  it("adds nothing when Claude Code is not installed", async () => {
    const accounts = await boot({ claudeInstalled: false });

    await expect(accounts.add({ name: "Work" })).rejects.toMatchObject({
      code: "CLAUDE_CODE.MISSING",
    });
    await expect(accounts.list()).resolves.toStrictEqual([DEFAULT_ROW]);
    expect(bed.auth.signIns).toStrictEqual([]);
  });

  it("signs a new account in with the pasted code and keeps its e-mail and plan", async () => {
    const accounts = await boot();
    const added = await accounts.add({ name: "Work" });
    const folder = join(CLAUDE_ACCOUNT_ROOT, added.id);
    expect(bed.auth.signIns).toStrictEqual([
      { accountId: added.id, executable: "/usr/bin/claude", folder },
    ]);
    const watched = changesOf(
      accounts.watchSignIn({ accountId: added.id }, {}),
    );

    await accounts.enterSignInCode({
      accountId: added.id,
      code: SIGN_IN_CODE,
    });

    await expect(watched).resolves.toContainEqual({
      kind: "signed-in",
      email: EMAIL,
      plan: "max",
    });
    bed.auth.answer(folder, {
      kind: "unreadable",
    });
    await expect(accounts.list()).resolves.toStrictEqual([
      DEFAULT_ROW,
      { ...added, state: "unknown", email: EMAIL, plan: "max" },
    ]);
  });

  it("lists an account signing in while its sign-in runs, without reading it", async () => {
    const accounts = await boot();
    const added = await accounts.add({ name: "Work" });

    const listed = await accounts.list();

    expect(listed[1]?.state).toBe("signing-in");
    expect(bed.auth.asked).toStrictEqual([]);
    await accounts.cancelSignIn({ accountId: added.id });
  });

  it.each([
    {
      name: "claude exits with another code",
      script: { code: null, exitCode: 1 },
      end: { kind: "failed", reason: "exited" },
    },
    {
      name: "claude exits 0 but the folder reads signed out",
      script: { code: null, signsIn: false },
      end: { kind: "failed", reason: "not-signed-in" },
    },
  ])(
    "ends failed and keeps the account signed out when $name",
    async ({ script, end }) => {
      const accounts = await boot();
      const added = await addedSignedOut(accounts, "Work");
      bed.auth.script(join(CLAUDE_ACCOUNT_ROOT, added.id), script);

      await accounts.signInAgain({ accountId: added.id });

      await expect(
        changesOf(accounts.watchSignIn({ accountId: added.id }, {})),
      ).resolves.toContainEqual(end);
      await expect(accounts.list()).resolves.toStrictEqual([
        DEFAULT_ROW,
        added,
      ]);
    },
  );

  it("ends timed out when nobody finishes the sign-in in ten minutes", async () => {
    const accounts = await boot();
    const added = await addedSignedOut(accounts, "Work");
    bed.auth.script(join(CLAUDE_ACCOUNT_ROOT, added.id), { hangs: true });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    await accounts.signInAgain({ accountId: added.id });
    const watched = changesOf(
      accounts.watchSignIn({ accountId: added.id }, {}),
    );
    await vi.advanceTimersByTimeAsync(600_000);

    await expect(watched).resolves.toContainEqual({
      kind: "failed",
      reason: "timed-out",
    });
  });

  it("ends cancelled and keeps the account signed out", async () => {
    const accounts = await boot();
    const added = await accounts.add({ name: "Work" });
    const watched = changesOf(
      accounts.watchSignIn({ accountId: added.id }, {}),
    );

    await accounts.cancelSignIn({ accountId: added.id });

    await expect(watched).resolves.toContainEqual({ kind: "cancelled" });
    await expect(accounts.list()).resolves.toStrictEqual([
      DEFAULT_ROW,
      { ...added, state: "signed-out" },
    ]);
  });

  it("signs in again after linking the shared items Claude Code gained since", async () => {
    const accounts = await boot();
    const added = await addedSignedOut(accounts, "Work");
    bed.folders.putFolder(join(CLAUDE_ACCOUNT_HOME, ".claude", "plans"));

    await accounts.signInAgain({ accountId: added.id });

    expect(
      bed.folders.linkOf(join(CLAUDE_ACCOUNT_ROOT, added.id, "plans")),
    ).toBe(join(CLAUDE_ACCOUNT_HOME, ".claude", "plans"));
    expect(bed.auth.signIns).toHaveLength(2);
    await accounts.cancelSignIn({ accountId: added.id });
  });

  it("refuses to sign in the default account or one it does not hold", async () => {
    const accounts = await boot();

    for (const accountId of ["default", UNKNOWN]) {
      await expect(accounts.signInAgain({ accountId })).rejects.toThrow(
        ClaudeAccountNotFoundException,
      );
    }
  });

  it("refuses a pasted code when no sign-in runs for the account", async () => {
    const accounts = await boot();
    const added = await addedSignedOut(accounts, "Work");

    await expect(
      accounts.enterSignInCode({ accountId: added.id, code: "123" }),
    ).rejects.toThrow(ClaudeAccountSignInNotRunningException);
  });

  describe("removing a Claude account", () => {
    interface Moment {
      accountId: string;
      signingIn: boolean;
      signedOut: number;
      hasFolder: boolean;
    }

    function watchTurningOff(accounts: ClaudeAccountService): Moment[] {
      const moments: Moment[] = [];
      accounts.turnOffWith({
        turnOffOn: async (accountId) => {
          const listed = await accounts.list();
          moments.push({
            accountId,
            signingIn:
              listed.find((row) => row.id === accountId)?.state ===
              "signing-in",
            signedOut: bed.auth.signOuts.length,
            hasFolder: bed.folders.isFolder(
              join(CLAUDE_ACCOUNT_ROOT, accountId),
            ),
          });
        },
      });
      return moments;
    }

    it("cancels its sign-in, turns its sessions off, signs it out, then deletes its folder and its row", async () => {
      const accounts = await boot();
      const added = await accounts.add({ name: "Work" });
      const moments = watchTurningOff(accounts);

      await accounts.remove({ accountId: added.id });

      expect(moments).toStrictEqual([
        {
          accountId: added.id,
          signingIn: false,
          signedOut: 0,
          hasFolder: true,
        },
      ]);
      expect(bed.auth.signOuts).toStrictEqual([
        {
          accountId: added.id,
          executable: "/usr/bin/claude",
          folder: join(CLAUDE_ACCOUNT_ROOT, added.id),
        },
      ]);
      expect(bed.folders.isFolder(join(CLAUDE_ACCOUNT_ROOT, added.id))).toBe(
        false,
      );
      expect(bed.folders.pathsUnder(CLAUDE_ACCOUNT_ROOT)).toStrictEqual([]);
      await expect(accounts.list()).resolves.toStrictEqual([DEFAULT_ROW]);
    });

    it("deletes nothing when claude fails to sign the account out", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      bed.auth.failSignOut(join(CLAUDE_ACCOUNT_ROOT, work.id), 1);

      await expect(accounts.remove({ accountId: work.id })).rejects.toThrow(
        ClaudeAccountSignOutFailedException,
      );

      expect(bed.folders.isFolder(join(CLAUDE_ACCOUNT_ROOT, work.id))).toBe(
        true,
      );
      await expect(accounts.list()).resolves.toStrictEqual([DEFAULT_ROW, work]);
    });

    it("still removes the account, without signing it out, while Claude Code is not installed", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      bed.claudeCode.replace(CLAUDE_CODE_NOT_EXECUTABLE);

      await accounts.remove({ accountId: work.id });

      expect(bed.auth.signOuts).toStrictEqual([]);
      expect(bed.folders.isFolder(join(CLAUDE_ACCOUNT_ROOT, work.id))).toBe(
        false,
      );
      await expect(accounts.list()).resolves.toStrictEqual([DEFAULT_ROW]);
    });

    it("removes the row of an account whose folder is already gone, without signing it out", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      bed.folders.forget(join(CLAUDE_ACCOUNT_ROOT, work.id));

      await accounts.remove({ accountId: work.id });

      expect(bed.auth.signOuts).toStrictEqual([]);
      await expect(accounts.list()).resolves.toStrictEqual([DEFAULT_ROW]);
    });

    it("refuses to remove an account whose folder is a link, without signing anything out through it", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      const folder = join(CLAUDE_ACCOUNT_ROOT, work.id);
      bed.folders.forget(folder);
      bed.folders.putLink(folder, join(CLAUDE_ACCOUNT_HOME, ".claude"));

      await expect(accounts.remove({ accountId: work.id })).rejects.toThrow(
        "not a Claude account folder",
      );

      expect(bed.auth.signOuts).toStrictEqual([]);
      expect(bed.folders.linkOf(folder)).toBe(
        join(CLAUDE_ACCOUNT_HOME, ".claude"),
      );
    });

    it("deletes nothing when its folder cannot be read", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      const folder = join(CLAUDE_ACCOUNT_ROOT, work.id);
      bed.folders.failEntryAt(folder);

      await expect(accounts.remove({ accountId: work.id })).rejects.toThrow(
        "EACCES",
      );

      expect(bed.auth.signOuts).toStrictEqual([]);
      expect(bed.folders.isFolder(folder)).toBe(true);
      await expect(accounts.list()).resolves.toStrictEqual([
        DEFAULT_ROW,
        { ...work, state: "unknown" },
      ]);
    });

    it("joins a removal of the same account already running, removing it once", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      const turnedOff: string[] = [];
      const release = Promise.withResolvers<void>();
      accounts.turnOffWith({
        turnOffOn: async (accountId) => {
          turnedOff.push(accountId);
          await release.promise;
        },
      });

      const first = accounts.remove({ accountId: work.id });
      const second = accounts.remove({ accountId: work.id });
      release.resolve();

      await expect(Promise.all([first, second])).resolves.toStrictEqual([
        undefined,
        undefined,
      ]);
      expect(turnedOff).toStrictEqual([work.id]);
      expect(bed.auth.signOuts).toHaveLength(1);
      await expect(accounts.list()).resolves.toStrictEqual([DEFAULT_ROW]);
    });

    it("waits for a status read of the account in flight before signing it out", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      const release = Promise.withResolvers<void>();
      const reading = bed.auth.pauseNextStatus(release.promise);

      const listing = accounts.list();
      await reading;
      const removal = accounts.remove({ accountId: work.id });
      await new Promise((resolve) => setImmediate(resolve));
      const signOutsWhileReading = bed.auth.signOuts.length;
      release.resolve();

      await listing;
      await removal;
      expect(signOutsWhileReading).toBe(0);
      expect(bed.auth.signOuts).toHaveLength(1);
      expect(bed.folders.pathsUnder(CLAUDE_ACCOUNT_ROOT)).toStrictEqual([]);
    });

    it("lists an account being removed as unknown, without reading its status", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      const turningOff = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      accounts.turnOffWith({
        turnOffOn: async () => {
          turningOff.resolve();
          await release.promise;
        },
      });

      const removal = accounts.remove({ accountId: work.id });
      await turningOff.promise;
      const asked = bed.auth.asked.length;
      const listed = await accounts.list();
      release.resolve();
      await removal;

      expect(listed).toStrictEqual([
        DEFAULT_ROW,
        { ...work, state: "unknown" },
      ]);
      expect(bed.auth.asked).toHaveLength(asked);
    });

    it("refuses to sign an account in again while its removal runs, as no longer held", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      const turningOff = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      accounts.turnOffWith({
        turnOffOn: async () => {
          turningOff.resolve();
          await release.promise;
        },
      });

      const removal = accounts.remove({ accountId: work.id });
      await turningOff.promise;
      const again = accounts.signInAgain({ accountId: work.id });
      release.resolve();

      await expect(again).rejects.toThrow(ClaudeAccountNotFoundException);
      await removal;
      expect(bed.folders.pathsUnder(CLAUDE_ACCOUNT_ROOT)).toStrictEqual([]);
    });

    it("refuses to rename an account while its removal runs, so the removed row never comes back", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      const turningOff = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      accounts.turnOffWith({
        turnOffOn: async () => {
          turningOff.resolve();
          await release.promise;
        },
      });

      const removal = accounts.remove({ accountId: work.id });
      await turningOff.promise;
      const renaming = accounts.rename({ accountId: work.id, name: "Renamed" });
      release.resolve();

      await expect(renaming).rejects.toThrow(ClaudeAccountNotFoundException);
      await removal;
      await expect(accounts.list()).resolves.toStrictEqual([DEFAULT_ROW]);
    });

    it("waits for a sign-in again being prepared, then removes what it prepared", async () => {
      const accounts = await boot();
      const work = await addedSignedOut(accounts, "Work");
      const folder = join(CLAUDE_ACCOUNT_ROOT, work.id);
      bed.folders.forget(folder);
      const release = Promise.withResolvers<void>();
      const preparing = bed.folders.pauseNextMakeFolder(release.promise);

      const again = accounts.signInAgain({ accountId: work.id });
      await preparing;
      const removal = accounts.remove({ accountId: work.id });
      await new Promise((resolve) => setImmediate(resolve));
      release.resolve();

      await again;
      await removal;
      expect(bed.folders.isFolder(folder)).toBe(false);
      expect(bed.folders.pathsUnder(CLAUDE_ACCOUNT_ROOT)).toStrictEqual([]);
      await expect(accounts.list()).resolves.toStrictEqual([DEFAULT_ROW]);
    });

    it("refuses to remove the default account or one it does not hold, turning nothing off", async () => {
      const accounts = await boot();
      const moments = watchTurningOff(accounts);

      for (const accountId of ["default", UNKNOWN]) {
        await expect(accounts.remove({ accountId })).rejects.toThrow(
          ClaudeAccountNotFoundException,
        );
      }
      expect(moments).toStrictEqual([]);
      expect(bed.auth.signOuts).toStrictEqual([]);
    });
  });

  describe("the account a start runs on", () => {
    const START = { sessionId: "session-1", taskId: "task-1" };
    let task: FakeChoiceSource;

    async function bootChoosing(): Promise<ClaudeAccountService> {
      task = choiceSource("task");
      return boot({ sources: [task] });
    }

    async function chosenAccount(
      accounts: ClaudeAccountService,
      loggedIn: boolean | null,
    ): Promise<string> {
      const added = await addedSignedOut(accounts, "Work");
      bed.auth.answer(
        join(CLAUDE_ACCOUNT_ROOT, added.id),
        loggedIn === null
          ? { kind: "unreadable" }
          : { kind: "read", loggedIn, email: EMAIL, plan: "max" },
      );
      task.answer({ kind: "added", accountId: added.id });
      bed.auth.asked.length = 0;
      return added.id;
    }

    async function refusalOf(accounts: ClaudeAccountService): Promise<unknown> {
      return accounts.startingAccount(START).catch((error: unknown) => error);
    }

    it("starts on the default account with nothing added to the environment and nothing read", async () => {
      const accounts = await boot();

      await expect(accounts.startingAccount(START)).resolves.toStrictEqual({
        choice: { kind: "default" },
        level: "default",
        env: {},
      });
      expect(bed.auth.asked).toStrictEqual([]);
    });

    it("starts on a signed-in added account with its folder as CLAUDE_CONFIG_DIR", async () => {
      const accounts = await bootChoosing();
      const accountId = await chosenAccount(accounts, true);

      await expect(accounts.startingAccount(START)).resolves.toStrictEqual({
        choice: { kind: "added", accountId },
        level: "task",
        env: { CLAUDE_CONFIG_DIR: join(CLAUDE_ACCOUNT_ROOT, accountId) },
      });
      expect(bed.auth.asked).toHaveLength(1);
    });

    it("links the shared items Claude Code gained since, before the start", async () => {
      const accounts = await bootChoosing();
      const accountId = await chosenAccount(accounts, true);
      bed.folders.putFolder(join(CLAUDE_ACCOUNT_HOME, ".claude", "todos"));

      await accounts.startingAccount(START);

      expect(
        bed.folders.linkOf(join(CLAUDE_ACCOUNT_ROOT, accountId, "todos")),
      ).toBe(join(CLAUDE_ACCOUNT_HOME, ".claude", "todos"));
    });

    it("starts on the same account when its sign-in cannot be read", async () => {
      const accounts = await bootChoosing();
      const accountId = await chosenAccount(accounts, null);

      await expect(accounts.startingAccount(START)).resolves.toMatchObject({
        choice: { kind: "added", accountId },
        env: { CLAUDE_CONFIG_DIR: join(CLAUDE_ACCOUNT_ROOT, accountId) },
      });
      expect(bed.logger.messages("warn")).toContain(
        "the sign-in of a Claude account could not be read before a start",
      );
    });

    it("starts on the same account without reading it while Claude Code is not installed", async () => {
      const accounts = await bootChoosing();
      const accountId = await chosenAccount(accounts, false);
      bed.claudeCode.replace(CLAUDE_CODE_NOT_EXECUTABLE);

      await expect(accounts.startingAccount(START)).resolves.toMatchObject({
        choice: { kind: "added", accountId },
      });
      expect(bed.auth.asked).toStrictEqual([]);
    });

    it("refuses an account signed out, with its name, level and reason", async () => {
      const accounts = await bootChoosing();
      const accountId = await chosenAccount(accounts, false);

      const refused = await refusalOf(accounts);

      expect(refused).toBeInstanceOf(ClaudeAccountUnavailableException);
      expect(refused).toMatchObject({
        metadata: {
          accountId,
          accountName: "Work",
          level: "task",
          reason: "signed-out",
        },
      });
    });

    it("refuses an account whose folder is gone as removed, without reading it", async () => {
      const accounts = await bootChoosing();
      const accountId = await chosenAccount(accounts, true);
      bed.folders.forget(join(CLAUDE_ACCOUNT_ROOT, accountId));

      await expect(refusalOf(accounts)).resolves.toMatchObject({
        metadata: {
          accountId,
          accountName: "Work",
          level: "task",
          reason: "removed",
        },
      });
      expect(bed.auth.asked).toStrictEqual([]);
    });

    it("refuses a start on an account while its removal runs, as removed", async () => {
      const accounts = await bootChoosing();
      const accountId = await chosenAccount(accounts, true);
      const turningOff = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      accounts.turnOffWith({
        turnOffOn: async () => {
          turningOff.resolve();
          await release.promise;
        },
      });

      const removal = accounts.remove({ accountId });
      await turningOff.promise;
      const refused = await refusalOf(accounts);
      release.resolve();
      await removal;

      expect(refused).toBeInstanceOf(ClaudeAccountUnavailableException);
      expect(refused).toMatchObject({
        metadata: {
          accountId,
          accountName: "Work",
          level: "task",
          reason: "removed",
        },
      });
    });

    it("waits for a start already linking the account, which it then refuses as removed, and leaves nothing behind", async () => {
      const accounts = await bootChoosing();
      const accountId = await chosenAccount(accounts, true);
      bed.folders.forget(join(CLAUDE_ACCOUNT_HOME, ".claude", "projects"));
      const release = Promise.withResolvers<void>();
      const linking = bed.folders.pauseNextMakeFolder(release.promise);
      const turnedOff: string[] = [];
      accounts.turnOffWith({
        turnOffOn: (id) => {
          turnedOff.push(id);
          return Promise.resolve();
        },
      });

      const refused = refusalOf(accounts);
      await linking;
      const removal = accounts.remove({ accountId });
      await new Promise((resolve) => setImmediate(resolve));
      const turnedOffWhileLinking = [...turnedOff];
      release.resolve();

      await removal;
      expect(turnedOffWhileLinking).toStrictEqual([]);
      expect(await refused).toMatchObject({
        metadata: { accountId, reason: "removed" },
      });
      expect(bed.folders.pathsUnder(CLAUDE_ACCOUNT_ROOT)).toStrictEqual([]);
    });

    it("hands the accepted account to the start before answering, and nothing when it refuses", async () => {
      const accounts = await bootChoosing();
      const accountId = await chosenAccount(accounts, true);
      const accepted: unknown[] = [];

      const answer = await accounts.startingAccount(START, (resolved) =>
        accepted.push(resolved),
      );
      task.answer({ kind: "added", accountId: UNKNOWN });
      await accounts
        .startingAccount(START, (resolved) => accepted.push(resolved))
        .catch(() => null);

      expect(accepted).toStrictEqual([
        { choice: { kind: "added", accountId }, level: "task" },
      ]);
      expect(answer).toMatchObject({ choice: { kind: "added", accountId } });
    });

    it("refuses an account whose folder is a link as removed, reading nothing and linking nothing through it", async () => {
      const accounts = await bootChoosing();
      const accountId = await chosenAccount(accounts, true);
      const folder = join(CLAUDE_ACCOUNT_ROOT, accountId);
      bed.folders.forget(folder);
      bed.folders.putLink(folder, "/somewhere/else");
      bed.folders.putFolder(join(CLAUDE_ACCOUNT_HOME, ".claude", "todos"));

      await expect(refusalOf(accounts)).resolves.toMatchObject({
        metadata: { accountId, reason: "removed" },
      });
      expect(bed.auth.asked).toStrictEqual([]);
      expect(bed.folders.pathsUnder(folder)).toStrictEqual([]);
    });

    it("refuses an account this device no longer holds as removed, with no name", async () => {
      const accounts = await bootChoosing();
      task.answer({ kind: "added", accountId: UNKNOWN });

      const refused = await refusalOf(accounts);

      expect(refused).toBeInstanceOf(ClaudeAccountUnavailableException);
      expect(refused).toMatchObject({
        metadata: {
          accountId: UNKNOWN,
          accountName: null,
          level: "task",
          reason: "removed",
        },
      });
    });
  });
});
