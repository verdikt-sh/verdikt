import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import type { Actor } from "@repo/host/command/actor";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000e001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000e001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const VALUE = "npm_0123456789abcdef";

describe("the commands of secrets", () => {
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

  it("keeps a secret typed out of sight, and prints its value nowhere", async () => {
    const set = await bed.run(["secret", "set", "NPM_TOKEN"], {
      tty: true,
      answer: VALUE,
    });
    expect(set).toMatchObject({
      exit: 0,
      out: 'Set "NPM_TOKEN". Undo: verdikt secret delete NPM_TOKEN\nEvery flow may use it.',
    });
    const listed = await bed.run(["secret", "list"]);
    const asJson = await bed.run(["secret", "list", "--json"]);
    expect(listed.out).toContain("NPM_TOKEN");
    for (const { frames } of [set, listed, asJson]) {
      expect(JSON.stringify(frames)).not.toContain(VALUE.slice(0, 4));
      expect(JSON.stringify(frames)).not.toContain(VALUE.slice(-4));
    }
    await expect(
      bed.run(["secret", "delete", "NPM_TOKEN", "--yes"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["secret", "delete", "NPM_TOKEN", "--yes"]),
    ).resolves.toMatchObject({ exit: 1 });
  });

  it("takes the value on standard input from a script, and refuses one too short or a wrong name", async () => {
    await expect(
      bed.run(["secret", "set", "NPM_TOKEN", "--stdin"], {
        stdin: `${VALUE}\n`,
      }),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["secret", "set", "SHORT", "--stdin"], { stdin: "ab" }),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("at least 8 characters"),
    });
    await expect(
      bed.run(["secret", "set", "npm-token"], { stdin: VALUE }),
    ).resolves.toMatchObject({ exit: 2 });
    await expect(
      bed.run(["secret", "set", "NPM_TOKEN", "--flow", "nope"], {
        stdin: VALUE,
      }),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining('No flow is named "nope".'),
    });
  });

  it("keeps the flows of a secret whose value it replaces, unless told otherwise", async () => {
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "ship", text: "steps:\n  - skill: research\n" },
    ]);
    const set = (...argv: string[]) =>
      bed.run(["secret", "set", "NPM_TOKEN", "--stdin", ...argv], {
        stdin: VALUE,
      });
    const only = "Only these flows may use it: ship.";
    await expect(set("--flow", "platform/ship")).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(only),
    });
    await expect(set()).resolves.toMatchObject({
      exit: 0,
      out: `Replaced the value of "NPM_TOKEN".\n${only}`,
    });
    await expect(set("--every-flow")).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Every flow may use it."),
    });
    await expect(set("--every-flow", "--flow", "ship")).resolves.toMatchObject({
      exit: 2,
    });
  });

  it("has the person type the value when an agent asks for a secret", async () => {
    await expect(
      bed.run(["secret", "set", "NPM_TOKEN", "--stdin"], {
        actor: AGENT,
        stdin: VALUE,
      }),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run(["secret", "set", "NPM_TOKEN"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3 });
    const [id] = bed.questions.everyId();
    expect(bed.questions.find(id ?? "")?.question.hidden).toEqual({
      label: "Value of NPM_TOKEN",
      atLeast: 8,
    });
  });

  it("answers yes to it only with the value, and keeps the question for one too short", async () => {
    const ask = () => bed.run(["secret", "set", "NPM_TOKEN"], { actor: AGENT });
    await ask();
    const id = bed.questions.open()[0]?.id ?? "";
    await expect(
      bed.run(["question", "answer", id, "yes"]),
    ).resolves.toMatchObject({ exit: 2 });
    expect(bed.questions.open()).toHaveLength(1);
    await expect(
      bed.run(["question", "answer", id, "yes"], { stdin: "ab" }),
    ).resolves.toMatchObject({ exit: 2 });
    expect(bed.questions.open()).toHaveLength(1);
    await expect(
      bed.run(["question", "answer", id, "yes"], {
        tty: true,
        answer: VALUE,
      }),
    ).resolves.toMatchObject({ exit: 0 });
    const listed = await bed.run(["secret", "list"]);
    expect(listed.out).toContain("NPM_TOKEN");
  });
});
