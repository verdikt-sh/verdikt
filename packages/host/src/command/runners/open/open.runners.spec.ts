import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000a001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000c001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };

describe("the open commands", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("adds a command of one's own, changes it and takes it out", async () => {
    await bed.run(["open", "set", "Git UI", "gitui -d {path}"]);
    await expect(
      bed.run(["open", "set", "Git UI", "gitui {path}"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: `Saved "Git UI". Try it: verdikt open task 'Git UI'. Undo: verdikt open set 'Git UI' 'gitui -d {path}'`,
    });
    const listed = await bed.run(["open", "list"]);
    expect(listed.out.match(/Git UI/gu)).toHaveLength(1);
    expect(listed.out).toContain("gitui {path}");

    await expect(
      bed.run(["open", "set", "Git UI", "--hide"]),
    ).resolves.toMatchObject({ exit: 2 });
    await expect(
      bed.run(["open", "set", "Git UI", "--remove"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: `Removed "Git UI". Undo: verdikt open set 'Git UI' 'gitui {path}'`,
    });
  });

  it("renames a command of one's own, and moves it before another", async () => {
    await bed.run(["open", "set", "Git UI", "gitui {path}"]);
    await bed.run(["open", "set", "Logs", "tail -f {path}"]);
    await expect(
      bed.run(["open", "set", "Logs", "--rename", "Tail"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: `Renamed "Logs" to "Tail". Undo: verdikt open set Tail --rename Logs`,
    });
    await expect(
      bed.run(["open", "set", "Tail", "--rename", "Git UI"]),
    ).resolves.toMatchObject({ exit: 2 });

    const moved = await bed.run(["open", "move", "Tail", "--before", "Git UI"]);
    expect(moved).toMatchObject({
      exit: 0,
      out: `Moved "Tail" before "Git UI". Undo: verdikt open move Tail`,
    });
    const { out } = await bed.run(["open", "list"]);
    expect(out.indexOf("Tail")).toBeLessThan(out.indexOf("Git UI"));

    await bed.run(["open", "move", "Tail"]);
    const back = await bed.run(["open", "list"]);
    expect(back.out.indexOf("Tail")).toBeGreaterThan(
      back.out.indexOf("Git UI"),
    );
  });

  it("puts the whole command in the question an agent asks", async () => {
    const run = bed.run(["open", "set", "Git UI", "gitui -d {path}"], {
      actor: AGENT,
    });
    await expect(run).resolves.toMatchObject({ exit: 3 });
    expect(bed.questions.open()).toMatchObject([
      { subjects: ['"Git UI"'], details: ["Command: gitui -d {path}"] },
    ]);
    const listed = await bed.run(["open", "list"]);
    expect(listed.out).not.toContain("Git UI");
  });

  it("opens nothing in an app it does not know", async () => {
    await expect(
      bed.run(["open", "task", "nowhere", "--task", "a001"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("verdikt open list"),
    });
    await expect(
      bed.run(["open", "file", "a.ts", "--with", "vim", "--task", "a001"]),
    ).resolves.toMatchObject({ exit: 2 });
  });
});
