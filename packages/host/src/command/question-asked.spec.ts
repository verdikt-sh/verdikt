import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000d001";
const OTHER = "0190a3c2-7b1e-7c00-8000-00000000d002";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000d001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const SCRIPT: Actor = { kind: "step", taskId: TASK, runId: "r", seq: 2 };

describe("what a question says", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "Fix it" });
    await bed.createTask({
      id: OTHER,
      sessionId: "0190a3c2-7b1e-7c00-9000-00000000d002",
      prompt: "Speed up the search",
    });
  });

  afterEach(async () => {
    await bed.close();
  });

  it.each([
    {
      argv: ["task", "archive", "d002"],
      act: "archive the task",
      subject: "Speed up the search",
    },
    {
      argv: ["task", "rename", "d002", "stolen"],
      act: "rename the task",
      subject: "Speed up the search",
    },
    {
      argv: ["script", "revoke", "platform"],
      act: "stop trusting",
      subject: "platform",
    },
  ])(
    "names the act and its subject for $argv",
    async ({ argv, act, subject }) => {
      await bed.run(argv, { actor: SCRIPT });
      const [question] = bed.questions.open();
      expect(question?.action).toContain(act);
      expect(question?.subjects.join(" ")).toContain(subject);
    },
  );

  it("tells a person that it cannot be undone, and does it only once confirmed", async () => {
    await bed.run(["secret", "delete", "NPM_TOKEN"], { actor: AGENT });
    await bed.run(["report", "create", "It broke", "--title", "It broke"], {
      actor: AGENT,
    });
    const id = bed.questions.open()[0]?.id ?? "";
    await expect(bed.run(["question", "show", id])).resolves.toMatchObject({
      out: expect.stringContaining("This cannot be undone."),
    });
    await expect(
      bed.run(["question", "answer", id, "yes"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("This cannot be undone."),
    });
    expect(bed.questions.open().map((one) => one.id)).toContain(id);
  });
});
