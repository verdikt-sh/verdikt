import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { type Actor, AT_THE_TERMINAL } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-000000000002";
const ME = "0190a3c2-7b1e-7c00-8000-0000000000e1";

const PERSONAL_TASK = "0190a3c2-7b1e-7c00-8000-00000000a001";
const ORG_TASK = "0190a3c2-7b1e-7c00-8000-00000000a002";
const OTHER_ORG_TASK = "0190a3c2-7b1e-7c00-8000-00000000a003";

function sessionOf(taskId: string): string {
  return taskId.replace("-8000-", "-9000-");
}

function agentOf(taskId: string): Actor {
  return { kind: "session", taskId, sessionId: sessionOf(taskId) };
}

describe("the space an agent reaches", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    const preferences = bed.app.get(PreferenceService);
    await preferences.attachOrganisation({ orgId: ORG, owner: ME });
    await preferences.attachOrganisation({ orgId: OTHER_ORG, owner: ME });
    for (const [id, orgId, prompt] of [
      [PERSONAL_TASK, null, "Fix the login"],
      [ORG_TASK, ORG, "Rate limit the API"],
      [OTHER_ORG_TASK, OTHER_ORG, "Write the docs"],
    ] as const) {
      await bed.createTask({ id, sessionId: sessionOf(id), prompt, orgId });
    }
  });

  afterEach(async () => {
    await bed.close();
  });

  async function titlesFor(actor: Actor): Promise<string[]> {
    const { out } = await bed.run(["task", "list", "--json"], { actor });
    const { tasks }: { tasks: { title: string }[] } = JSON.parse(out);
    return tasks.map(({ title }) => title).toSorted();
  }

  it("lists only the tasks of its own task's organisation", async () => {
    await expect(titlesFor(agentOf(ORG_TASK))).resolves.toEqual([
      "Rate limit the API",
    ]);
    await expect(titlesFor(agentOf(OTHER_ORG_TASK))).resolves.toEqual([
      "Write the docs",
    ]);
  });

  it("lists only Personal tasks when its own task is Personal", async () => {
    await expect(titlesFor(agentOf(PERSONAL_TASK))).resolves.toEqual([
      "Fix the login",
    ]);
  });

  it("does not reach a task of another space by its id", async () => {
    const shown = await bed.run(["task", "show", ORG_TASK], {
      actor: agentOf(PERSONAL_TASK),
    });

    expect(shown.exit).not.toBe(0);
    expect(shown.out).not.toContain("Rate limit the API");
  });

  it("reads the board of its own space while the window shows another", async () => {
    const board = await bed.run(["task", "board", "--json"], {
      actor: agentOf(ORG_TASK),
    });

    expect({ exit: board.exit, err: board.err }).toEqual({ exit: 0, err: "" });
  });

  it("leaves a person at the terminal every space", async () => {
    await expect(titlesFor(AT_THE_TERMINAL)).resolves.toEqual([
      "Fix the login",
      "Rate limit the API",
      "Write the docs",
    ]);
  });
});
