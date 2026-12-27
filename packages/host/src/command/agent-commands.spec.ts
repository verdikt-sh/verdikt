import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000a001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000a001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };

describe("the commands only a session has", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    bed.services.sessions.answerHooksWith({
      diagnostics: () => Promise.resolve("## Versions"),
      flowCheck: (_sessionId, name) =>
        Promise.resolve({
          checked: true,
          passed: name === "ship",
          text: `${name} was read`,
        }),
      outputs: {
        keysOf: () =>
          Promise.resolve({
            labels: new Map(),
            declared: ["url"],
            recorded: [],
          }),
        record: () => Promise.resolve(),
      },
    });
  });

  afterEach(async () => {
    await bed.close();
  });

  const asAgent = (...argv: string[]) => bed.run(argv, { actor: AGENT });

  it("reports a friction, and prints why one is refused", async () => {
    await expect(
      asAgent("friction", "the", "tests", "are", "slow"),
    ).resolves.toMatchObject({ exit: 0, out: "Friction reported." });
    await expect(asAgent("friction", "x".repeat(1001))).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("at most 1000 characters"),
    });
  });

  it("prints the diagnostics of its session, and the verdict of a flow", async () => {
    await expect(asAgent("diagnostics")).resolves.toMatchObject({
      exit: 0,
      out: "## Versions",
    });
    await expect(asAgent("flow", "check", "ship")).resolves.toMatchObject({
      exit: 0,
      out: "ship was read",
    });
    await expect(asAgent("flow", "check", "broken")).resolves.toMatchObject({
      exit: 1,
      out: "broken was read",
    });
  });

  it("records no output for a session that plays no step", async () => {
    await expect(asAgent("output", "url=x")).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("Only a step of a flow records outputs"),
    });
  });

  it("refuses them to a person at a terminal", async () => {
    await expect(bed.run(["friction", "slow"])).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("only works inside a session"),
    });
  });

  it("answers no ask outside of a notify script", async () => {
    await expect(
      asAgent("flow", "answer", "--ask", "a", "--choice", "yes"),
    ).resolves.toMatchObject({ exit: 1 });
  });
});
