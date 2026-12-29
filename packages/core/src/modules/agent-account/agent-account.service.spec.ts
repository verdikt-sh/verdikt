import { EventBus } from "@nestjs/cqrs";
import { AgentAccountSignOutSettledEvent } from "@repo/core/modules/agent-account/domain/agent-account-sign-out-settled.event";
import { AgentAccountSignedOutEvent } from "@repo/core/modules/agent-account/domain/agent-account-signed-out.event";
import type { SignInChange } from "@repo/core/modules/agent-account/domain/agent-account.types";
import { AccountMembershipService } from "@repo/core/modules/agent-account/services/account-membership/account-membership.service";
import {
  ACCOUNT_ORG,
  type AgentAccountBed,
  bootAgentAccounts,
  OTHER_ORG,
} from "@repo/core/test-utils/agent-account-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OWN = "own";
const WORK = "work@example.com";

function signOutsTold(events: EventBus): string[] {
  const seen: string[] = [];
  events.subscribe((event) => {
    if (event instanceof AgentAccountSignedOutEvent) {
      seen.push(`signed out ${event.props.email ?? ""}`);
    } else if (event instanceof AgentAccountSignOutSettledEvent) {
      seen.push("settled");
    }
  });
  return seen;
}

describe("AgentAccountService", () => {
  let bed: AgentAccountBed;

  beforeEach(async () => {
    bed = await bootAgentAccounts();
    bed.provider.signedInAs(OWN, "own@example.com");
  });

  afterEach(async () => {
    await bed.module.close();
  });

  const take = (sessionId: string, signal: AbortSignal | null = null) =>
    bed.accounts.take(
      { sessionId, taskId: `task-${sessionId}`, agent: "claude" },
      { signal },
    );

  async function runs(sessionId: string): Promise<void> {
    const taken = await take(sessionId);
    await bed.accounts.settles(
      { sessionId, taskId: `task-${sessionId}`, agent: "claude" },
      taken?.accountId ?? "",
    );
  }

  const overview = async (agent = "claude") => {
    const shown = (await bed.accounts.overview({ readsSignIns: true }))
      .overview;
    return {
      ...shown,
      accounts: shown.accounts.filter(({ provider }) => provider === agent),
      spaces: shown.spaces.filter(({ provider }) => provider === agent),
    };
  };

  const sessionShown = async (sessionId: string) =>
    (await overview()).sessions.find((one) => one.sessionId === sessionId) ??
    null;

  const settles = (sessionId: string, accountId: string) =>
    bed.accounts.settles(
      { sessionId, taskId: `task-${sessionId}`, agent: "claude" },
      accountId,
    );

  async function signingIn(accountId: string): Promise<SignInChange[]> {
    const seen: SignInChange[] = [];
    for await (const change of bed.accounts.watchSignIn({ accountId }, {})) {
      seen.push(change);
    }
    return seen;
  }

  async function waitingToChoose(signal: AbortSignal) {
    await bed.addAccount(WORK);
    await bed.join(ACCOUNT_ORG);
    bed.tasks.set("task-s", ACCOUNT_ORG);
    const started = take("s", signal);
    started.catch(() => null);
    await expect.poll(() => sessionShown("s")).not.toBeNull();
    return { started };
  }

  describe("with the terminal's account only", () => {
    it("starts a session as before, without reading the sign-in", async () => {
      bed.provider.signedOutNow(OWN);

      await expect(take("s")).resolves.toMatchObject({
        accountId: OWN,
        env: {},
      });
      expect(bed.provider.reads).toStrictEqual([]);
    });

    it("starts an organisation nobody chose an account for", async () => {
      await bed.join(ACCOUNT_ORG);
      bed.tasks.set("task-s", ACCOUNT_ORG);

      await expect(take("s")).resolves.toMatchObject({ accountId: OWN });
      expect(await overview()).toMatchObject({
        spaces: [
          { spaceId: "personal", accountId: OWN },
          { spaceId: ACCOUNT_ORG, accountId: OWN },
        ],
        sessions: [],
      });
    });

    it("reads its email once Settings asks for it, never before", async () => {
      await expect(
        bed.accounts.overview({ readsSignIns: false }),
      ).resolves.toMatchObject({
        overview: {
          accounts: [
            { id: OWN, email: null },
            { id: "own-codex", provider: "codex", email: null },
            { id: "own-grok", provider: "grok", email: null },
          ],
        },
      });
      expect(bed.provider.reads).toStrictEqual([]);

      expect((await overview()).accounts).toStrictEqual([
        {
          id: OWN,
          provider: "claude",
          own: true,
          email: "own@example.com",
          plan: "max",
          state: "signed-in",
          signingIn: false,
        },
      ]);
    });

    it("is neither removed nor signed out, and can be signed in again", async () => {
      await expect(bed.accounts.remove({ accountId: OWN })).rejects.toThrow(
        "not removed from here",
      );
      expect(bed.provider.signedOut).toStrictEqual([]);

      bed.provider.signedOutNow(OWN);
      bed.provider.signsInAs({ email: "own@example.com" });
      await bed.accounts.signIn({ accountId: OWN });
      await bed.accounts.enterCode({ accountId: OWN, code: "code" });
      await expect(signingIn(OWN)).resolves.toContainEqual({
        kind: "signed-in",
        accountId: OWN,
        email: "own@example.com",
      });
    });
  });

  describe("signing in", () => {
    it("keeps no account of an agent that offers none", async () => {
      await expect(
        bed.accounts.add({ provider: "none" }),
      ).rejects.toMatchObject({ code: "AGENT_ACCOUNT.NOT_OFFERED" });
    });

    it("lists a new account only once it is signed in", async () => {
      const { accountId } = await bed.accounts.add({ provider: "claude" });
      expect((await overview()).accounts).toHaveLength(1);

      bed.provider.signsInAs({ email: WORK });
      await bed.accounts.enterCode({ accountId, code: "code" });
      await signingIn(accountId);

      expect((await overview()).accounts).toMatchObject([
        { id: OWN },
        { id: accountId, email: WORK, own: false, state: "signed-in" },
      ]);
    });

    it("keeps a sign-in whose status answers late", async () => {
      const { accountId } = await bed.accounts.add({ provider: "claude" });
      bed.provider.signsInAs({ email: WORK });
      bed.provider.cannotRead(accountId, 2);
      await bed.accounts.enterCode({ accountId, code: "code" });

      expect((await signingIn(accountId)).at(-1)).toMatchObject({
        kind: "signed-in",
        email: WORK,
      });
    });

    it("signs out before it drops a sign-in it could not read, and tries again at the next launch when it cannot", async () => {
      const { accountId } = await bed.accounts.add({ provider: "claude" });
      bed.provider.signsInAs({ email: WORK });
      bed.provider.cannotRead(accountId, 100);
      bed.provider.refuseSignOut();
      await bed.accounts.enterCode({ accountId, code: "code" });

      expect((await signingIn(accountId)).at(-1)).toMatchObject({
        kind: "failed",
      });
      expect(bed.provider.removed).toStrictEqual([]);
      expect((await overview()).accounts).toHaveLength(1);

      bed.provider.allowSignOut();
      await bed.module.get(AccountMembershipService).onApplicationBootstrap();
      await vi.waitFor(() => {
        expect(bed.provider.removed).toStrictEqual([accountId]);
      });
      expect(bed.provider.signedOut).toStrictEqual([accountId]);
    });

    it("replays the last change to a late watcher, then ends", async () => {
      const { accountId } = await bed.accounts.add({ provider: "claude" });
      await bed.accounts.cancelSignIn({ accountId });

      await expect(signingIn(accountId)).resolves.toStrictEqual([
        { kind: "cancelled" },
      ]);
    });

    it.each(["failed", "cancelled"] as const)(
      "drops a new account whose sign-in %s",
      async (end) => {
        const { accountId } = await bed.accounts.add({ provider: "claude" });
        await (end === "failed"
          ? bed.accounts.enterCode({ accountId, code: "wrong" })
          : bed.accounts.cancelSignIn({ accountId }));
        const changes = await signingIn(accountId);

        expect(changes.at(-1)).toMatchObject({ kind: end });
        expect(bed.provider.removed).toStrictEqual([accountId]);
        await expect(bed.accounts.signIn({ accountId })).rejects.toThrow(
          "no agent account",
        );
      },
    );

    it("refuses an account already listed, whatever the case of its email", async () => {
      const { accountId } = await bed.accounts.add({ provider: "claude" });
      bed.provider.signsInAs({ email: "Own@Example.com" });
      await bed.accounts.enterCode({ accountId, code: "code" });

      expect((await signingIn(accountId)).at(-1)).toStrictEqual({
        kind: "failed",
        reason: "already-listed",
        email: "Own@Example.com",
      });
      expect(bed.provider.signedOut).toStrictEqual([accountId]);
      expect((await overview()).accounts).toHaveLength(1);
    });

    it("keeps an account signed out when the browser signs another one in", async () => {
      const work = await bed.addAccount(WORK);
      bed.provider.signedOutNow(work);
      bed.provider.signsInAs({ email: "other@example.com" });
      await bed.accounts.signIn({ accountId: work });
      await bed.accounts.enterCode({ accountId: work, code: "code" });

      expect((await signingIn(work)).at(-1)).toStrictEqual({
        kind: "failed",
        reason: "other-account",
        email: "other@example.com",
      });
      expect((await overview()).accounts.at(-1)).toMatchObject({
        email: WORK,
        state: "signed-out",
      });
    });

    it("refuses a code when no sign-in runs", async () => {
      await expect(
        bed.accounts.enterCode({ accountId: OWN, code: "code" }),
      ).rejects.toThrow("no sign-in is running");
    });
  });

  describe("an account found signed out", () => {
    it("is told once, not at each reading, and settled once signed in again", async () => {
      const work = await bed.addAccount(WORK);
      const seen = signOutsTold(bed.module.get(EventBus));
      bed.provider.signedOutNow(work);
      await overview();
      await overview();
      expect(seen).toEqual([`signed out ${WORK}`]);

      bed.provider.signsInAs({ email: WORK });
      await bed.accounts.signIn({ accountId: work });
      await bed.accounts.enterCode({ accountId: work, code: "code" });
      await signingIn(work);
      await overview();

      expect(seen).toEqual([`signed out ${WORK}`, "settled"]);
    });

    it("is not told when it was so at the first reading", async () => {
      bed.provider.signedOutNow(OWN);
      const seen = signOutsTold(bed.module.get(EventBus));

      await overview();

      expect(seen).toEqual([]);
    });

    it("is not told when the user removes it, and is settled when they remove it after", async () => {
      const work = await bed.addAccount(WORK);
      const other = await bed.addAccount("third@example.com");
      const seen = signOutsTold(bed.module.get(EventBus));

      await bed.accounts.remove({ accountId: work });
      expect(seen).toEqual([]);

      bed.provider.signedOutNow(other);
      await overview();
      await bed.accounts.remove({ accountId: other });

      expect(seen).toEqual(["signed out third@example.com", "settled"]);
    });
  });

  describe("the account of a start", () => {
    it("is the one of the task's space", async () => {
      await bed.join(ACCOUNT_ORG);
      const work = await bed.addAccount(WORK);
      await bed.accounts.changeSpaceAccount({
        spaceId: ACCOUNT_ORG,
        accountId: work,
        running: "keep",
      });
      bed.tasks.set("task-org", ACCOUNT_ORG);

      await expect(take("org")).resolves.toStrictEqual({
        accountId: work,
        env: { FAKE_ACCOUNT_FOLDER: `/accounts/${work}` },
        conversations: {
          folder: `/conversations/${work}`,
          seenAs: `/accounts/${work}/projects`,
        },
      });
      await expect(take("personal")).resolves.toMatchObject({ accountId: OWN });
    });

    it("stays the terminal's own for the organisations connected before the second account", async () => {
      await bed.join(ACCOUNT_ORG);
      await bed.addAccount(WORK);
      bed.tasks.set("task-s", ACCOUNT_ORG);

      await expect(take("s")).resolves.toMatchObject({ accountId: OWN });
    });

    it("is asked for in an organisation joined later, and the first choice starts the session", async () => {
      const work = await bed.addAccount(WORK);
      await bed.join(ACCOUNT_ORG);
      bed.tasks.set("task-s", ACCOUNT_ORG);
      const started = take("s");
      await expect
        .poll(() => sessionShown("s"))
        .toMatchObject({ waiting: "not-chosen", nextAccountId: null });

      await bed.accounts.changeSpaceAccount({
        spaceId: ACCOUNT_ORG,
        accountId: work,
        running: "keep",
      });

      await expect(started).resolves.toMatchObject({ accountId: work });
      expect(await sessionShown("s")).toMatchObject({
        accountId: work,
        waiting: null,
      });
    });

    it("waits while it is signed out, takes no other one, and starts by itself once signed in", async () => {
      const work = await bed.addAccount(WORK);
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "keep",
      });
      bed.provider.signedOutNow(work);
      await overview();
      const started = take("s");
      await expect
        .poll(() => sessionShown("s"))
        .toMatchObject({
          accountId: null,
          nextAccountId: work,
          waiting: "signed-out",
        });

      bed.provider.signsInAs({ email: WORK });
      await bed.accounts.signIn({ accountId: work });
      await bed.accounts.enterCode({ accountId: work, code: "code" });

      await expect(started).resolves.toMatchObject({ accountId: work });
    });

    it("reads the sign-in again before a start when the last reading is old", async () => {
      const work = await bed.addAccount(WORK);
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "keep",
      });
      bed.provider.signedOutNow(work);
      bed.clock.advance(5 * 60 * 1000);
      const page = new AbortController();

      const starting = bed.accounts
        .take(
          { sessionId: "s", taskId: "t", agent: "claude" },
          { signal: page.signal },
        )
        .catch(() => "given up");
      await vi.waitFor(async () => {
        expect((await overview()).sessions).toMatchObject([
          { sessionId: "s", waiting: "signed-out" },
        ]);
      });
      page.abort();
      await expect(starting).resolves.toBe("given up");
    });

    it("takes the new account when the one of its space changes while it starts", async () => {
      const work = await bed.addAccount(WORK);
      const environmentOf = bed.provider.environmentOf.bind(bed.provider);
      vi.spyOn(bed.provider, "environmentOf").mockImplementationOnce(
        async (account) => {
          await bed.accounts.changeSpaceAccount({
            spaceId: "personal",
            accountId: work,
            running: "keep",
          });
          return environmentOf(account);
        },
      );

      await expect(take("s")).resolves.toMatchObject({ accountId: work });
    });

    it("does not wait on a sign-in nobody could read", async () => {
      const work = await bed.addAccount(WORK);
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "keep",
      });
      bed.provider.answer(work, { kind: "unreadable" });
      await overview();

      await expect(take("s")).resolves.toMatchObject({ accountId: work });
    });

    it("is no longer waited for once the terminal is closed", async () => {
      const closing = new AbortController();
      const { started } = await waitingToChoose(closing.signal);

      closing.abort(new Error("closed"));

      await expect(started).rejects.toThrow("closed");
      expect(await sessionShown("s")).toBeNull();
    });

    it("is no longer waited for once the session is turned off", async () => {
      const { started } = await waitingToChoose(new AbortController().signal);

      bed.accounts.giveUp("s");

      await expect(started).resolves.toBeNull();
      expect(await sessionShown("s")).toBeNull();
    });

    it("gives a title the account of its task and a report the one on screen, or none", async () => {
      const work = await bed.addAccount(WORK);
      await bed.join(ACCOUNT_ORG);
      bed.tasks.set("task-s", ACCOUNT_ORG);
      await expect(
        bed.accounts.environmentOfTask("task-s", "claude"),
      ).resolves.toBeNull();
      await bed.accounts.changeSpaceAccount({
        spaceId: ACCOUNT_ORG,
        accountId: work,
        running: "keep",
      });

      await expect(
        bed.accounts.environmentOfTask("task-s", "claude"),
      ).resolves.toStrictEqual({ FAKE_ACCOUNT_FOLDER: `/accounts/${work}` });
      await expect(
        bed.accounts.environmentShown("claude"),
      ).resolves.toStrictEqual({});
      bed.provider.signedOutNow(work);
      await overview();
      await expect(
        bed.accounts.environmentOfTask("task-s", "claude"),
      ).resolves.toBeNull();
    });
  });

  describe("a session that starts while the account of its space changes", () => {
    let work: string;

    beforeEach(async () => {
      work = await bed.addAccount(WORK);
      await take("s");
    });

    const change = () =>
      bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "restart",
      });

    it("lets the old account go when the change comes before its program", async () => {
      await change();

      await expect(settles("s", OWN)).resolves.toBe(false);
      expect(bed.restarted).toStrictEqual([]);
      await expect(take("s")).resolves.toMatchObject({ accountId: work });
      await expect(settles("s", work)).resolves.toBe(true);
    });

    it("is restarted when the change comes after", async () => {
      await expect(settles("s", OWN)).resolves.toBe(true);
      await change();

      expect(bed.restarted).toStrictEqual(["s"]);
    });

    it("never stays on the old account unsaid when both come at once", async () => {
      const [settled] = await Promise.all([settles("s", OWN), change()]);

      expect(bed.restarted).toStrictEqual(settled ? ["s"] : []);
    });

    it("is not counted among the running ones, as it takes the new account by itself", async () => {
      await expect(
        bed.accounts.changeFacts({ spaceId: "personal", accountId: work }),
      ).resolves.toMatchObject({ running: 0 });
    });
  });

  describe("changing the account of a space", () => {
    let work: string;

    beforeEach(async () => {
      work = await bed.addAccount(WORK);
      await runs("idle");
      await runs("busy");
      await runs("step");
      bed.work.set("busy", { isBusy: true, playsStep: false });
      bed.work.set("step", { isBusy: true, playsStep: true });
    });

    const change = (running: "keep" | "restart" | "each", accountId = work) =>
      bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId,
        running,
      });

    it("counts the sessions it touches, and what a restart would interrupt", async () => {
      await expect(
        bed.accounts.changeFacts({ spaceId: "personal", accountId: work }),
      ).resolves.toStrictEqual({ running: 3, interrupted: 1, inFlowRuns: 1 });
    });

    it("counts none already on the chosen account, nor in another space", async () => {
      await expect(
        bed.accounts.changeFacts({ spaceId: "personal", accountId: OWN }),
      ).resolves.toMatchObject({ running: 0 });
      await bed.join(ACCOUNT_ORG);
      await expect(
        bed.accounts.changeFacts({ spaceId: ACCOUNT_ORG, accountId: work }),
      ).resolves.toMatchObject({ running: 0 });
    });

    it("keep: leaves them running, the new account at the next start", async () => {
      await change("keep");

      expect(await sessionShown("idle")).toMatchObject({
        accountId: OWN,
        nextAccountId: work,
        choice: null,
      });
      expect(bed.restarted).toStrictEqual([]);
    });

    it("restart: restarts every one but those that play a step", async () => {
      await change("restart");

      expect(bed.restarted.toSorted()).toStrictEqual(["busy", "idle"]);
    });

    it("each: asks per session but those that play a step, and keeps the old account until then", async () => {
      await change("each");

      expect(await sessionShown("idle")).toMatchObject({
        nextAccountId: OWN,
        choice: { fromAccountId: OWN, toAccountId: work },
      });
      expect(await sessionShown("step")).toMatchObject({
        nextAccountId: work,
        choice: null,
      });
      expect(bed.restarted).toStrictEqual([]);
    });

    it("each, new: restarts that session on the new account", async () => {
      await change("each");
      await bed.accounts.chooseForSession({
        sessionId: "idle",
        accountId: work,
      });

      expect(bed.restarted).toStrictEqual(["idle"]);
      expect(await sessionShown("idle")).toMatchObject({
        nextAccountId: work,
        choice: null,
      });
      expect((await sessionShown("busy"))?.choice).not.toBeNull();
    });

    it("each, old: keeps that session there, resumes included", async () => {
      await change("each");
      await bed.accounts.chooseForSession({
        sessionId: "idle",
        accountId: OWN,
      });
      bed.accounts.ended("idle");

      expect((await sessionShown("idle"))?.choice).toBeNull();
      await expect(take("idle")).resolves.toMatchObject({ accountId: OWN });
      expect(bed.restarted).toStrictEqual([]);
    });

    it("refuses a third account for a session, and a session with nothing to choose", async () => {
      await change("each");
      const third = await bed.addAccount("third@example.com");

      await expect(
        bed.accounts.chooseForSession({ sessionId: "idle", accountId: third }),
      ).rejects.toThrow("not one of the two");
      await expect(
        bed.accounts.chooseForSession({ sessionId: "none", accountId: OWN }),
      ).rejects.toThrow("no account is left to choose");
    });

    it("drops what was left to choose once the space is back on the old account", async () => {
      await change("each");
      await change("keep", OWN);

      expect(await sessionShown("idle")).toMatchObject({
        nextAccountId: OWN,
        choice: null,
      });
    });

    it("replaces what was left to choose when the account of the space changes again, sessions off included", async () => {
      const third = await bed.addAccount("third@example.com");
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "each",
      });
      bed.accounts.ended("idle");

      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: third,
        running: "keep",
      });

      await expect(take("idle")).resolves.toMatchObject({ accountId: third });
    });

    it("forgets the choice of a session whose task moved", async () => {
      await bed.join(ACCOUNT_ORG);
      await bed.accounts.changeSpaceAccount({
        spaceId: ACCOUNT_ORG,
        accountId: work,
        running: "keep",
      });
      await change("each");
      bed.tasks.set("task-idle", ACCOUNT_ORG);

      expect(await sessionShown("idle")).toMatchObject({
        nextAccountId: work,
        choice: null,
      });
    });

    it("refuses an unknown account and an unknown space", async () => {
      await expect(change("keep", "nobody")).rejects.toThrow(
        "no agent account",
      );
      await expect(
        bed.accounts.changeSpaceAccount({
          spaceId: OTHER_ORG,
          accountId: work,
          running: "keep",
        }),
      ).rejects.toThrow("no connected space");
    });
  });

  describe("leaving", () => {
    it("forgets the account of an organisation that is left", async () => {
      const work = await bed.addAccount(WORK);
      await bed.join(ACCOUNT_ORG);
      await bed.accounts.changeSpaceAccount({
        spaceId: ACCOUNT_ORG,
        accountId: work,
        running: "keep",
      });

      await bed.leave(ACCOUNT_ORG);
      await expect.poll(async () => (await overview()).spaces).toHaveLength(1);
      await bed.join(ACCOUNT_ORG);

      await expect
        .poll(async () => (await overview()).spaces.at(-1))
        .toMatchObject({ spaceId: ACCOUNT_ORG, accountId: null });
    });

    it("removes an account: signs it out, turns its sessions off and asks its spaces again", async () => {
      const work = await bed.addAccount(WORK);
      await bed.addAccount("third@example.com");
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "keep",
      });
      await runs("s");

      await bed.accounts.remove({ accountId: work });

      expect(bed.turnedOff).toStrictEqual(["s"]);
      expect(bed.provider.signedOut).toStrictEqual([work]);
      expect(bed.provider.removed).toStrictEqual([work]);
      expect(await overview()).toMatchObject({
        accounts: [{ id: OWN }, { email: "third@example.com" }],
        spaces: [{ spaceId: "personal", accountId: null }],
      });
    });

    it("keeps an account that could not be signed out", async () => {
      const work = await bed.addAccount(WORK);
      bed.provider.refuseSignOut();

      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "keep",
      });
      await runs("s");

      await expect(bed.accounts.remove({ accountId: work })).rejects.toThrow(
        "could not be signed out",
      );
      expect((await overview()).accounts).toHaveLength(2);
      expect(bed.provider.removed).toStrictEqual([]);
      expect(bed.turnedOff).toStrictEqual([]);
    });

    it("refuses to remove an account a flow step runs on, and touches nothing", async () => {
      const work = await bed.addAccount(WORK);
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "keep",
      });
      await runs("s");
      await runs("step");
      bed.work.set("step", { isBusy: true, playsStep: true });

      await expect(
        bed.accounts.remove({ accountId: work }),
      ).rejects.toMatchObject({ code: "AGENT_ACCOUNT.PLAYS_FLOW_STEP" });

      expect(bed.turnedOff).toStrictEqual([]);
      expect(bed.provider.signedOut).toStrictEqual([]);
      expect((await overview()).accounts).toHaveLength(2);
    });

    it("takes no account that is being removed", async () => {
      const work = await bed.addAccount(WORK);
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "keep",
      });
      await take("s");
      const settled: boolean[] = [];
      const signOut = bed.provider.signOut.bind(bed.provider);
      vi.spyOn(bed.provider, "signOut").mockImplementationOnce(
        async (account) => {
          settled.push(await settles("s", work));
          return signOut(account);
        },
      );

      await bed.accounts.remove({ accountId: work });

      expect(settled).toStrictEqual([false]);
      expect(bed.turnedOff).toStrictEqual([]);
    });

    it("holds a session that waits for an account whose removal fails, and never gives it another one", async () => {
      const work = await bed.addAccount(WORK);
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "keep",
      });
      bed.provider.signedOutNow(work);
      await overview();
      const starting = take("s");
      bed.provider.refuseSignOut();

      await expect(bed.accounts.remove({ accountId: work })).rejects.toThrow(
        "could not be signed out",
      );
      expect((await overview()).sessions).toMatchObject([
        { sessionId: "s", accountId: null, waiting: "signed-out" },
      ]);

      bed.provider.signedInAs(work, WORK);
      await overview();
      await expect(starting).resolves.toMatchObject({ accountId: work });
    });

    it("asks nothing once the terminal's account is the only one left", async () => {
      const work = await bed.addAccount(WORK);
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "keep",
      });
      await bed.accounts.remove({ accountId: work });

      await expect(take("s")).resolves.toMatchObject({ accountId: OWN });
    });
  });

  describe.each(["codex", "grok"])("the accounts of %s", (agent) => {
    const provider = () => {
      const found = bed.providers.get(agent);
      if (found === undefined) {
        throw new Error("no provider");
      }
      return found;
    };
    const start = (sessionId: string, of = agent) =>
      bed.accounts.take(
        { sessionId, taskId: `task-${sessionId}`, agent: of },
        { signal: null },
      );
    const own = `own-${agent}`;

    beforeEach(() => {
      provider().signedInAs(own, "own@example.com");
    });

    it("start on the person's own one, as before, while it is the only one", async () => {
      await expect(start("s")).resolves.toStrictEqual({
        accountId: own,
        env: {},
        conversations: { folder: `/own/${agent}`, seenAs: `/own/${agent}` },
      });
      expect(provider().reads).toStrictEqual([]);
    });

    it("take a second one with the email another agent already uses", async () => {
      const work = await bed.addAccount(WORK, agent);
      await bed.addAccount(WORK);

      expect((await overview(agent)).accounts).toMatchObject([
        { id: own, own: true, email: "own@example.com" },
        { id: work, own: false, email: WORK, state: "signed-in" },
      ]);
    });

    it("start a session of an organisation on the one it was given, and leave the other agents where they are", async () => {
      await bed.join(ACCOUNT_ORG);
      const work = await bed.addAccount(WORK, agent);
      bed.tasks.set("task-s", ACCOUNT_ORG);
      await bed.accounts.changeSpaceAccount({
        spaceId: ACCOUNT_ORG,
        accountId: work,
        running: "keep",
      });

      await expect(start("s")).resolves.toMatchObject({
        accountId: work,
        env: { FAKE_ACCOUNT_FOLDER: `/accounts/${work}` },
      });
      await expect(start("personal")).resolves.toMatchObject({
        accountId: own,
      });
      bed.tasks.set("task-other", ACCOUNT_ORG);
      await expect(start("other", "claude")).resolves.toMatchObject({
        accountId: OWN,
        env: {},
      });
      await expect(
        bed.accounts.environmentOfTask("task-s", agent),
      ).resolves.toStrictEqual({ FAKE_ACCOUNT_FOLDER: `/accounts/${work}` });
      await expect(
        bed.accounts.environmentOfTask("task-s", "claude"),
      ).resolves.toStrictEqual({});
    });

    it("touch only their own sessions when the account of a space changes", async () => {
      const work = await bed.addAccount(WORK, agent);
      await runs("claude");
      const session = { sessionId: "s", taskId: "task-s", agent };
      await start("s");
      await bed.accounts.settles(session, own);

      await expect(
        bed.accounts.changeFacts({ spaceId: "personal", accountId: work }),
      ).resolves.toMatchObject({ running: 1 });
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "restart",
      });

      expect(bed.restarted).toStrictEqual(["s"]);
      expect((await overview()).spaces).toMatchObject([{ accountId: OWN }]);
    });

    it("are removed one by one, never the person's own", async () => {
      const work = await bed.addAccount(WORK, agent);
      await bed.accounts.remove({ accountId: work });

      expect(provider().removed).toStrictEqual([work]);
      expect(bed.provider.removed).toStrictEqual([]);
      await expect(bed.accounts.remove({ accountId: own })).rejects.toThrow(
        "not removed from here",
      );
    });
  });
});
