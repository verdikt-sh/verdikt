import { EventBus } from "@nestjs/cqrs";
import { TaskLabelsAskedEvent } from "@repo/core/modules/task/domain/task/task-labels-asked.event";
import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000f101";
const OTHER = "0190a3c2-7b1e-7c00-8000-00000000f102";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000f101";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };

describe("the label commands", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "Fix it" });
    await bed.createTask({
      id: OTHER,
      sessionId: "0190a3c2-7b1e-7c00-9000-00000000f102",
      prompt: "Speed it up",
    });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  function label(...argv: string[]) {
    return bed.run(["label", ...argv]);
  }

  function byAgent(...argv: string[]) {
    return bed.run(["label", ...argv], { actor: AGENT });
  }

  it("says what a task is for, replaces a value, and how to undo each", async () => {
    await expect(
      label("set", "client=acme", "internal", "--task", "f101"),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'Labelled "Fix it" client=acme, internal. Undo: verdikt label remove client internal --task f101',
    });
    await expect(
      label("set", "client=nova", "--task", "f101"),
    ).resolves.toMatchObject({
      out: expect.stringContaining(
        "Undo: verdikt label set client=acme --task f101",
      ),
    });
    const { out } = await label("show", "--task", "f101");
    expect(out).toMatch(/^client +nova +you$/mu);
    await expect(label("list")).resolves.toMatchObject({
      out: expect.stringMatching(/^client=nova +1$/mu),
    });
    await expect(
      label("remove", "client", "--task", "f101"),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(
        "Undo: verdikt label set client=nova --task f101",
      ),
    });
    await expect(
      label("remove", "client", "--task", "f101"),
    ).resolves.toMatchObject({ exit: 1 });
  });

  it("refuses what no label takes, before anything is written", async () => {
    for (const words of [["=nova"], ["1client=a"], ["a=1", "a=2"]]) {
      await expect(
        label("set", ...words, "--task", "f101"),
      ).resolves.toMatchObject({ exit: 2 });
    }
    await expect(label("list")).resolves.toMatchObject({
      out: expect.stringContaining("No label yet."),
    });
  });

  it("lets an agent label its task without asking, never over another value", async () => {
    await expect(byAgent("set", "client=acme")).resolves.toMatchObject({
      exit: 0,
    });
    expect((await label("show", "--task", "f101")).out).toMatch(
      /^client +acme +Claude \(agent\)$/mu,
    );
    await expect(byAgent("set", "client=nova")).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("This task is already client=acme."),
    });
    await expect(byAgent("remove", "client")).resolves.toMatchObject({
      exit: 0,
    });
    expect(bed.questions.open()).toEqual([]);
  });

  it("asks the user before an agent takes off a label set by hand", async () => {
    await label("set", "client=acme", "--task", "f101");
    await expect(byAgent("remove", "client")).resolves.toMatchObject({
      exit: 3,
    });
    expect(bed.questions.open()[0]?.details).toContain(
      "Set by hand: client=acme",
    );
    expect((await label("list")).out).toContain("client=acme");
  });

  it("renames a value on every task, and says how to undo it", async () => {
    await label("set", "client=acme", "--task", "f101");
    await label("set", "client=acme", "--task", "f102");
    await expect(
      label("rename", "client=acme", "Acme Corp"),
    ).resolves.toMatchObject({
      exit: 0,
      out: "client=acme is now client=Acme Corp, on 2 tasks. Undo: verdikt label rename 'client=Acme Corp' client=acme",
    });
    expect((await label("list")).out).toMatch(/^client=Acme Corp +2$/mu);
    await expect(
      label("rename", "client=orbit", "nova"),
    ).resolves.toMatchObject({ exit: 1 });
  });

  it("asks the user before an agent renames a label, and says what it merges", async () => {
    await label("set", "client=acme", "--task", "f101");
    await label("set", "client=nova", "--task", "f102");
    await expect(
      byAgent("rename", "client=acme", "client=nova"),
    ).resolves.toMatchObject({ exit: 3 });
    const details = bed.questions.open()[0]?.details.join("\n") ?? "";
    expect(details).toContain("To: client=nova");
    expect(details).toContain("On: 1 task");
    expect(details).toContain("Merges with client=nova, on 1 task");
    expect((await label("list")).out).toContain("client=acme");
  });

  it("removes a label from every task only once the user confirmed", async () => {
    await label("set", "client=test", "--task", "f101");
    await expect(byAgent("hide", "client=test")).resolves.toMatchObject({
      exit: 3,
    });
    const refused = await bed.run(["label", "hide", "client=test"], {
      tty: true,
      answer: "n",
    });
    expect(refused.asked.join("\n")).toContain("You cannot undo it");
    await expect(label("hide", "client=test", "--yes")).resolves.toMatchObject({
      exit: 0,
      out: "Removed client=test from 1 task.",
    });
    expect((await label("list")).out).toContain("No label yet.");
  });

  it("keeps the label of a task over the one a flow found", async () => {
    await label("set", "client=acme", "--task", "f101");
    await expect(
      label("keep", "client", "--task", "f101"),
    ).resolves.toMatchObject({ exit: 1 });
    bed.app.get(EventBus).publish(
      new TaskLabelsAskedEvent({
        taskId: TASK,
        labels: [],
        flow: {
          name: "report",
          runId: null,
          labels: [{ key: "client", value: "nova" }],
        },
      }),
    );
    await vi.waitFor(async () => {
      expect((await label("show", "--task", "f101")).out).toContain(
        "report found client=nova. Take it:",
      );
    });
    expect((await label("show", "--task", "f101")).out).toContain(
      "Take it: verdikt label set client=nova --task f101. Leave it: verdikt label keep client --task f101",
    );
    expect((await label("show", "--task", "f102")).out).toBe(
      "No label yet. Add one: verdikt label set client=<name> --task f102",
    );
    await expect(
      label("keep", "client", "--task", "f101"),
    ).resolves.toMatchObject({ exit: 0 });
    expect((await label("show", "--task", "f101")).out).not.toContain("found");
  });
});
