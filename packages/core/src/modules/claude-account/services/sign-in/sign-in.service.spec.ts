import type { SignInChange } from "@repo/core/modules/claude-account/domain/claude-account.types";
import { ClaudeAccountSignInNotRunningException } from "@repo/core/modules/claude-account/domain/claude-account/claude-account.exceptions";
import { SignInService } from "@repo/core/modules/claude-account/services/sign-in/sign-in.service";
import {
  bootClaudeAccounts,
  type ClaudeAccountBed,
} from "@repo/core/test-utils/claude-account-testing";
import { afterEach, describe, expect, it } from "vitest";

const ACCOUNT = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const FOLDER = `/verdikt/claude-accounts/${ACCOUNT}`;
const AUTH = {
  accountId: ACCOUNT,
  executable: "/usr/bin/claude",
  folder: FOLDER,
};
const LINK = {
  url: "https://claude.com/cai/oauth/authorize?code=true&state=spec",
  manualUrl: "https://claude.ai/oauth/authorize?spec",
};
const SIGNED_IN: SignInChange = {
  kind: "signed-in",
  email: "test@verdikt.invalid",
  plan: "max",
};

function noRecord(): Promise<void> {
  return Promise.resolve();
}

async function collected(
  changes: AsyncIterable<SignInChange>,
): Promise<SignInChange[]> {
  const seen: SignInChange[] = [];
  for await (const change of changes) {
    seen.push(change);
  }
  return seen;
}

describe("SignInService", () => {
  let bed: ClaudeAccountBed;

  async function boot(): Promise<SignInService> {
    bed = await bootClaudeAccounts();
    return bed.module.get(SignInService);
  }

  afterEach(async () => {
    await bed.module.close();
  });

  it("ends with the change its settle gives once claude exits 0", async () => {
    const signIns = await boot();
    bed.auth.script(FOLDER, { link: LINK, code: null });

    await signIns.start({
      auth: AUTH,
      record: noRecord,
      settle: () => Promise.resolve(SIGNED_IN),
    });

    await expect.poll(() => signIns.isLive(ACCOUNT)).toBe(false);
    await expect(collected(signIns.watch(ACCOUNT, {}))).resolves.toStrictEqual([
      SIGNED_IN,
    ]);
  });

  it("replays the last change to a late watcher, then follows the run", async () => {
    const signIns = await boot();
    bed.auth.script(FOLDER, { link: LINK });
    await signIns.start({
      auth: AUTH,
      record: noRecord,
      settle: () => Promise.resolve(SIGNED_IN),
    });
    await expect
      .poll(async () => (await signIns.watch(ACCOUNT, {}).next()).value)
      .toStrictEqual({ kind: "link", ...LINK });

    const watched = collected(signIns.watch(ACCOUNT, {}));
    signIns.enterCode(ACCOUNT, "fake-sign-in-code");

    await expect(watched).resolves.toStrictEqual([
      { kind: "link", ...LINK },
      SIGNED_IN,
    ]);
    expect(bed.auth.written).toStrictEqual(["fake-sign-in-code"]);
  });

  it("ends failed when claude exits with another code, without settling", async () => {
    const signIns = await boot();
    bed.auth.script(FOLDER, { code: null, exitCode: 1 });
    const settled: string[] = [];

    await signIns.start({
      auth: AUTH,
      record: noRecord,
      settle: () => {
        settled.push(ACCOUNT);
        return Promise.resolve(SIGNED_IN);
      },
    });

    await expect(collected(signIns.watch(ACCOUNT, {}))).resolves.toContainEqual(
      { kind: "failed", reason: "exited" },
    );
    expect(settled).toStrictEqual([]);
  });

  it("ends failed when claude cannot start", async () => {
    const signIns = await boot();
    bed.auth.refuseSignIn(new Error("spawn claude ENOENT"));

    await signIns.start({
      auth: AUTH,
      record: noRecord,
      settle: () => Promise.resolve(SIGNED_IN),
    });

    await expect(collected(signIns.watch(ACCOUNT, {}))).resolves.toStrictEqual([
      { kind: "failed", reason: "exited" },
    ]);
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({ message: "a Claude sign-in could not start" }),
    );
  });

  it("ends cancelled once cancelled, and a second start cancels the first", async () => {
    const signIns = await boot();
    bed.auth.script(FOLDER, { hangs: true });
    await signIns.start({
      auth: AUTH,
      record: noRecord,
      settle: () => Promise.resolve(SIGNED_IN),
    });
    const first = collected(signIns.watch(ACCOUNT, {}));

    await signIns.start({
      auth: AUTH,
      record: noRecord,
      settle: () => Promise.resolve(SIGNED_IN),
    });

    await expect(first).resolves.toContainEqual({ kind: "cancelled" });
    expect(signIns.isLive(ACCOUNT)).toBe(true);
    const second = collected(signIns.watch(ACCOUNT, {}));
    await signIns.cancel(ACCOUNT);
    await expect(second).resolves.toContainEqual({ kind: "cancelled" });
    expect(signIns.isLive(ACCOUNT)).toBe(false);
  });

  it("lets only the last of two starts made at once run, the first ending cancelled without settling", async () => {
    const signIns = await boot();
    bed.auth.script(FOLDER, { link: LINK, code: null });
    const settled: string[] = [];
    const recorded: string[] = [];
    const startOf = (name: string): Promise<void> =>
      signIns.start({
        auth: AUTH,
        settle: () => {
          settled.push(name);
          return Promise.resolve(SIGNED_IN);
        },
        record: () => {
          recorded.push(name);
          return Promise.resolve();
        },
      });

    await Promise.all([startOf("first"), startOf("second")]);

    await expect.poll(() => signIns.isLive(ACCOUNT)).toBe(false);
    await expect(collected(signIns.watch(ACCOUNT, {}))).resolves.toStrictEqual([
      SIGNED_IN,
    ]);
    expect({ settled, recorded }).toStrictEqual({
      settled: ["second"],
      recorded: ["second"],
    });
  });

  it("never records a run superseded while it settles, and ends it cancelled", async () => {
    const signIns = await boot();
    bed.auth.script(FOLDER, { link: LINK, code: null });
    const settling = Promise.withResolvers<SignInChange>();
    const asked = Promise.withResolvers<void>();
    const recorded: string[] = [];
    await signIns.start({
      auth: AUTH,
      settle: () => {
        asked.resolve();
        return settling.promise;
      },
      record: () => {
        recorded.push("first");
        return Promise.resolve();
      },
    });
    const first = collected(signIns.watch(ACCOUNT, {}));
    await asked.promise;
    bed.auth.script(FOLDER, { link: LINK, hangs: true });

    const second = signIns.start({
      auth: AUTH,
      settle: () => Promise.resolve(SIGNED_IN),
      record: noRecord,
    });
    settling.resolve(SIGNED_IN);
    await second;

    await expect(first).resolves.toContainEqual({ kind: "cancelled" });
    expect(recorded).toStrictEqual([]);
    expect(signIns.isLive(ACCOUNT)).toBe(true);
    await signIns.cancel(ACCOUNT);
  });

  it("refuses a code when no run is live, and cancels nothing then", async () => {
    const signIns = await boot();

    expect(() => {
      signIns.enterCode(ACCOUNT, "fake-sign-in-code");
    }).toThrow(ClaudeAccountSignInNotRunningException);
    await expect(signIns.cancel(ACCOUNT)).resolves.toBeUndefined();
    await expect(collected(signIns.watch(ACCOUNT, {}))).resolves.toStrictEqual(
      [],
    );
  });

  it("stops following when the watcher leaves", async () => {
    const signIns = await boot();
    bed.auth.script(FOLDER, { hangs: true, link: null });
    await signIns.start({
      auth: AUTH,
      record: noRecord,
      settle: () => Promise.resolve(SIGNED_IN),
    });
    const leaving = new AbortController();

    const watched = collected(
      signIns.watch(ACCOUNT, { signal: leaving.signal }),
    );
    leaving.abort();

    await expect(watched).resolves.toStrictEqual([{ kind: "started" }]);
  });
});
