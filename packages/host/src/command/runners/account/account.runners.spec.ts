import { setTimeout as pause } from "node:timers/promises";

import { fakeAccountProviderOf } from "@repo/core/test-utils/agent-account-testing";
import type { Actor } from "@repo/host/command/actor";
import {
  bootConnected,
  type ConnectedBed,
} from "@repo/host/test/connected-commands";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000f001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000f001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const WORK = "ada@example.com";

describe("the commands of the agent accounts", () => {
  let connected: ConnectedBed;
  let provider: ReturnType<typeof fakeAccountProviderOf>;

  beforeEach(async () => {
    connected = await bootConnected();
    provider = fakeAccountProviderOf(connected.bed.app);
    provider.signedInAs("own", "own@example.com");
    provider.signsInAs({ email: WORK });
    while (!(await accountsListed()).includes("Northwind")) {
      await pause(20);
    }
  });

  afterEach(async () => {
    const { errors } = connected.bed;
    await connected.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  async function accountsListed(): Promise<string> {
    return (await connected.bed.run(["account", "list"])).out;
  }

  async function opened(): Promise<string> {
    const { bed } = connected;
    const { out, exit } = await bed.run(["account", "add"]);
    expect(exit).toBe(0);
    expect(out).toContain("https://example.com/sign-in");
    return /sign-in (\S+) --code/u.exec(out)?.[1] ?? "";
  }

  async function added(): Promise<string> {
    const id = await opened();
    await expect(
      connected.bed.run(["account", "sign-in", id, "--code", "code"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: `Signed in to "${WORK}" (${id.slice(-4)}).`,
    });
    return id;
  }

  it("lists the account of the terminal, and who works with it", async () => {
    await expect(connected.bed.run(["account", "list"])).resolves.toMatchObject(
      {
        exit: 0,
        out: expect.stringMatching(
          /own\s+Claude\s+own@example\.com\s+max\s+signed in\s+yes\s+Personal, Northwind/u,
        ),
      },
    );
  });

  it("adds an account with the code the browser gave", async () => {
    await added();
    await expect(connected.bed.run(["account", "list"])).resolves.toMatchObject(
      {
        out: expect.stringMatching(/ada@example\.com\s+max\s+signed in/u),
      },
    );
  });

  it("refuses a wrong code, an account already there, and a sign-in that is over", async () => {
    const { bed } = connected;
    const id = await opened();
    await expect(
      bed.run(["account", "sign-in", id, "--code", "nope"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("Nothing was changed"),
    });
    await expect(
      bed.run(["account", "sign-in", id, "--code", "code"]),
    ).resolves.toMatchObject({ exit: 1 });
    await added();
    await expect(
      bed.run(["account", "sign-in", await opened(), "--code", "code"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: `The account ${WORK} is already in the list.\nTry: verdikt account list`,
    });
  });

  it("adds an account of the agent it is told, keeps it apart from those of the others, and gives it to a space", async () => {
    const { bed } = connected;
    const codex = fakeAccountProviderOf(bed.app, "codex");
    codex.signsInAs({ email: WORK });
    await added();
    const { out } = await bed.run(["account", "add", "--agent", "codex"]);
    const id = /sign-in (\S+) --code/u.exec(out)?.[1] ?? "";
    await bed.run(["account", "sign-in", id, "--code", "code"]);

    const list = await accountsListed();
    expect(list).toMatch(/Codex\s+ada@example\.com/u);
    expect(list).toMatch(/Claude\s+ada@example\.com/u);
    await expect(
      bed.run(["account", "use", WORK, "northwind"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining(`${WORK} (Codex)`),
    });
    await expect(
      bed.run(["account", "use", id, "northwind"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Undo: verdikt account use own-codex"),
    });
  });

  it("takes the words of the terminal for the agent that has several accounts", async () => {
    const { bed } = connected;
    await added();

    await expect(
      bed.run(["account", "use", "terminal", "northwind"]),
    ).resolves.toMatchObject({ exit: 0 });
  });

  it("gives up a sign-in", async () => {
    const { bed } = connected;
    const id = await opened();
    await expect(
      bed.run(["account", "sign-in", id, "--cancel"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["account", "sign-in", id, "--code", "code"]),
    ).resolves.toMatchObject({ exit: 1 });
  });

  it("gives a space its account, and says how to go back", async () => {
    const { bed } = connected;
    await added();
    await expect(
      bed.run(["account", "use", WORK, "northwind"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Northwind now uses "ada@example\.com"\. Undo: verdikt account use own \w{4}$/u,
      ),
    });
    await expect(bed.run(["account", "list"])).resolves.toMatchObject({
      out: expect.stringMatching(/ada@example\.com.*Northwind/u),
    });
    await expect(bed.run(["account", "use", WORK])).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("Say for what"),
    });
    await expect(
      bed.run(["account", "use", WORK, "personal", "--running", "now"]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("asks the person before an agent changes or removes an account", async () => {
    const { bed } = connected;
    await added();
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    const as = { actor: AGENT };
    await expect(
      bed.run(["account", "use", WORK, "personal"], as),
    ).resolves.toMatchObject({ exit: 3, out: "" });
    await expect(
      bed.run(["account", "remove", WORK], as),
    ).resolves.toMatchObject({ exit: 3, out: "" });
    expect(bed.questions.open()).toMatchObject([
      { details: ["For: Personal."], cannotUndo: false },
      { subjects: [`"${WORK}"`], cannotUndo: true },
    ]);
  });

  it("refuses a choice for a session that waits for none", async () => {
    const { bed } = connected;
    await added();
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    await expect(
      bed.run(["account", "use", WORK, "--session", "f001"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("waits for no choice of account"),
    });
  });

  it("removes an added account, never the one of the terminal", async () => {
    const { bed } = connected;
    const id = await added();
    await expect(
      bed.run(["account", "remove", "terminal", "--yes"]),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run(["account", "remove", WORK], { tty: true }),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run(["account", "remove", WORK, "--yes"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: `Removed "${WORK}" (${id.slice(-4)}).`,
    });
    expect(provider.removed).toContain(id);
  });
});
