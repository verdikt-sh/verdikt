import type { Actor } from "@repo/host/command/actor";
import { type CommandBed, bootCommands } from "@repo/host/test/command-testing";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const TASK = createUuidV7();
const SESSION = createUuidV7();
const AGENT: Actor = {
  kind: "session",
  sessionId: SESSION,
  taskId: TASK,
};

describe("the commands of the app itself", () => {
  let bed: CommandBed;

  beforeAll(async () => {
    bed = await bootCommands();
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
  });

  afterAll(async () => {
    await bed.close();
  });

  beforeEach(() => {
    bed.desktop.requests.length = 0;
    bed.desktop.answer = "done";
  });

  it("brings the window to the front, wherever it is", async () => {
    const { exit, out } = await bed.run(["app", "show"]);
    expect({ exit, out }).toEqual({ exit: 0, out: "Verdikt is in front." });
    expect(bed.desktop.requests).toEqual([{ kind: "show", link: null }]);
  });

  it("shows a task", async () => {
    const { exit } = await bed.run(["app", "show", TASK.slice(-6)]);
    expect(exit).toBe(0);
    expect(bed.desktop.requests).toEqual([
      {
        kind: "show",
        link: {
          kind: "place",
          taskId: TASK,
          path: null,
          orgId: null,
          memberTask: false,
        },
      },
    ]);
  });

  it("shows a session, an agent's own when it names none", async () => {
    const link = {
      kind: "notification",
      target: { kind: "session", taskId: TASK, sessionId: SESSION },
    };
    await bed.run(["app", "show", "--session", SESSION]);
    await bed.run(["app", "show"], { actor: AGENT });
    expect(bed.desktop.requests).toEqual([
      { kind: "show", link },
      { kind: "show", link },
    ]);
  });

  it("refuses a task and a session at once", async () => {
    const { exit } = await bed.run(["app", "show", TASK, "--session", SESSION]);
    expect(exit).toBe(2);
    expect(bed.desktop.requests).toEqual([]);
  });

  it("opens the window for a person, and leaves it where it is for an agent", async () => {
    const person = await bed.run(["app", "open"]);
    const agent = await bed.run(["app", "open"], { actor: AGENT });
    expect([person.exit, agent.exit]).toEqual([0, 0]);
    expect(bed.desktop.requests).toHaveLength(1);
  });

  it("quits once the person said yes in the command", async () => {
    const refused = await bed.run(["app", "quit"]);
    expect(refused.exit).not.toBe(0);
    expect(bed.desktop.requests).toEqual([]);
    const { exit, out } = await bed.run(["app", "quit", "--yes"]);
    expect({ exit, out }).toEqual({ exit: 0, out: "Quitting Verdikt." });
    expect(bed.desktop.requests).toEqual([{ kind: "quit" }]);
  });

  it("never quits for an agent before the person allowed it", async () => {
    const { exit } = await bed.run(["app", "quit", "--yes"], { actor: AGENT });
    expect(exit).not.toBe(0);
    expect(bed.desktop.requests).toEqual([]);
  });

  it("says that Verdikt needs no move", async () => {
    bed.desktop.answer = "not-needed";
    const { exit, err } = await bed.run(["app", "move", "--yes"]);
    expect(exit).toBe(1);
    expect(err).toContain("nothing to move");
  });
});

describe("the commands of the version and of this command", () => {
  let bed: CommandBed;

  beforeAll(async () => {
    bed = await bootCommands();
  });

  afterAll(async () => {
    await bed.close();
  });

  it("prints the version", async () => {
    const { exit, out } = await bed.run(["version"]);
    expect(exit).toBe(0);
    expect(out).toContain("9.9.9");
  });

  it("says in words that this build looks for no update", async () => {
    const { exit, out } = await bed.run(["update", "check"]);
    expect(exit).toBe(0);
    expect(out).toMatch(/up to date|does not look for updates/u);
  });

  it("installs nothing when it knows no newer version", async () => {
    const { exit, err } = await bed.run(["update", "install", "--yes"]);
    expect(exit).toBe(1);
    expect(err).toContain("verdikt update check");
    expect(bed.desktop.requests).toEqual([]);
  });

  it("says the command is not installed, and refuses in words where it cannot install it", async () => {
    const before = await bed.run(["command-line", "status"]);
    expect(before.out).toContain("is not installed");
    await expect(bed.run(["command-line", "remove"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Nothing was removed."),
    });
    const { exit, err } = await bed.run(["command-line", "install", "--yes"]);
    expect(exit).toBe(1);
    expect(err).not.toBe("");
    expect(bed.errors).toEqual([]);
  });

  it("asks a person before it installs the command", async () => {
    const { exit } = await bed.run(["command-line", "install"]);
    expect(exit).not.toBe(0);
  });

  it("refuses the completion of a shell it does not know", async () => {
    const { exit, err } = await bed.run(["completion", "tcsh"]);
    expect(exit).toBe(2);
    expect(err).toContain("zsh, bash, fish");
  });
});
