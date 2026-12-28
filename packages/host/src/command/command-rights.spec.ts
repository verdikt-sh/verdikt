import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import { fakeSkillDiskOf } from "@repo/core/test-utils/skill-testing";
import type { Actor } from "@repo/host/command/actor";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000c001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000c001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const STEP: Actor = {
  kind: "step",
  taskId: TASK,
  runId: "0190a3c2-7b1e-7c00-a000-00000000c001",
  seq: 0,
};
const STEPS = [
  "steps:",
  "  - id: scope",
  "    ask: Which scope?",
  "    next: { go: implement, stop: end }",
  "  - skill: implement",
  "    confirm: true",
  "",
].join("\n");
const WIDE = `version: 2\npermissions: full-access\n${STEPS}`;
const WIDE_SKILLS =
  "permissions: full-access\nsteps:\n  - skill: implement\n  - skill: implement\n";
const SAME_SKILLS = "steps:\n  - skill: implement\n  - skill: implement\n";
const FULL = "Permission: full-access";

describe("what an agent plays with more rights than its own", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "wide", text: WIDE },
      { name: "skills", text: WIDE_SKILLS },
      { name: "widest", text: WIDE_SKILLS },
      { name: "same", text: SAME_SKILLS },
      { name: "checked", text: "steps:\n  - run: ./scripts/check.sh\n" },
    ]);
    fakeFlowDiskOf(bed.app).putScripts(COMMAND_ROOT, {
      "scripts/check.sh": "#!/bin/sh\nexit 0\n",
    });
    fakeSkillDiskOf(bed.app).put(`${COMMAND_ROOT}/.claude/skills`, [
      { folder: "implement", text: "---\nname: implement\n---\n" },
    ]);
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Look after the runs",
    });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  async function asks(argv: readonly string[]): Promise<readonly string[]> {
    await expect(bed.run(argv, { actor: AGENT })).resolves.toMatchObject({
      exit: 3,
    });
    return bed.questions.open().flatMap(({ details }) => details);
  }

  async function played(flow: string, name: string): Promise<string> {
    const { out } = await bed.run(["task", "new", flow, "--json"]);
    return new RegExp(`"${name}":\\s*"([^"]+)"`, "u").exec(out)?.[1] ?? "";
  }

  it.each([
    { argv: ["task", "new", "/wide"] },
    { argv: ["session", "new", "/wide", "--local"] },
  ])("asks before $argv starts a flow that asks for more", async ({ argv }) => {
    await expect(asks(argv)).resolves.toContain(FULL);
  });

  it.each([
    { words: ["run", "restart", "scope"] },
    { words: ["step", "rerun", "scope"] },
    { words: ["step", "continue", "scope"] },
  ])(
    "asks before $words moves a run that has more, and names its task",
    async ({ words }) => {
      const run = await played("/wide", "runId");
      const details = await asks([...words, "--run", run]);
      expect(details).toEqual(
        expect.arrayContaining([
          FULL,
          expect.stringMatching(/^Task: .+ \(\w{4}\)$/u),
          expect.stringMatching(/^Run: wide \(\w{4}\)$/u),
        ]),
      );
    },
  );

  it("asks nothing of a script that starts a session in its own task", async () => {
    await expect(
      bed.run(["session", "new", "Say hi"], { actor: STEP }),
    ).resolves.toMatchObject({ exit: 0 });
    expect(bed.questions.open()).toEqual([]);
  });

  it("says that a script acts outside its own task, with no empty line", async () => {
    await expect(
      bed.run(["task", "new", "Say hi"], { actor: STEP }),
    ).resolves.toMatchObject({ exit: 3 });
    const [question] = bed.questions.open();
    expect(question?.action).toBe("start the task");
    expect(question?.details).toContain(
      "A script of a flow acts outside its own task",
    );
    expect(question?.details).not.toContain("");
  });

  it("keeps the yes to trust scripts when a setting changed meanwhile", async () => {
    const asked = bed.run(["flow", "trust", "checked"], { actor: AGENT });
    await vi.waitFor(() => {
      expect(bed.questions.open()).toHaveLength(1);
    });
    await bed.run(["preference", "set", "effort", "low"]);
    const [question] = bed.questions.open();
    await bed.questions.answer(question?.id ?? "", {
      allowed: true,
      hidden: null,
      settled: true,
      published: null,
    });
    await expect(asked).resolves.toMatchObject({ exit: 0 });
  });

  it("asks before going on to the next step of a run that has more", async () => {
    const session = await played("/skills", "sessionId");
    await expect(
      asks(["run", "next", "--session", session]),
    ).resolves.toContain(FULL);
  });

  it("asks before playing again a stopped run that has more", async () => {
    const run = await played("/wide", "runId");
    await bed.run(["run", "stop", run]);
    await expect(asks(["run", "again", run])).resolves.toContain(FULL);
  });

  it.each([
    ["a space", " /wide"],
    ["a new line", "\n/wide"],
    ["a tab", "\t/wide"],
    ["a no-break space", "\u00A0/wide"],
  ])("asks when %s stands before the flow", async (_, prompt) => {
    await expect(asks(["task", "new", prompt])).resolves.toContain(FULL);
    await expect(asks(["session", "new", prompt])).resolves.toContain(FULL);
  });

  it("asks for a flow that only its own branch has", async () => {
    bed.fakes.git.addRepository({
      root: COMMAND_ROOT,
      userName: "Ada",
      branches: ["main", "agent/x"],
    });
    bed.fakes.git.commitBranch({
      root: COMMAND_ROOT,
      ref: "refs/heads/agent/x",
      commit: "c9",
      tree: {
        ".verdikt/flows/mine.yaml": WIDE,
        ".claude/skills/implement/SKILL.md": "---\nname: implement\n---\n",
      },
    });
    await expect(
      asks(["task", "new", "/mine", "--branch", "agent/x"]),
    ).resolves.toContain(FULL);
  });

  it("asks all the same when two repos have the same name", async () => {
    const twin = "/code/other/platform";
    await bed.addRepo(twin);
    await expect(asks(["session", "new", "/wide"])).resolves.toContain(FULL);
  });

  it("does nothing on a yes once the flow asks for more than the question said", async () => {
    const flows = (mode: string): void => {
      fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
        { name: "grows", text: `version: 2\npermissions: ${mode}\n${STEPS}` },
      ]);
    };
    flows("auto");
    const argv = ["task", "new", "/grows"];
    const asked = bed.run(argv, { actor: AGENT });
    await vi.waitFor(() => {
      expect(bed.questions.open()).toHaveLength(1);
    });
    flows("full-access");
    await expect(asks(argv)).resolves.toContain(FULL);
    expect(bed.questions.open()).toHaveLength(2);
    await bed.questions.answer(bed.questions.open()[0]?.id ?? "", {
      allowed: true,
      hidden: null,
      settled: false,
      published: null,
    });
    await asked;
    const { out } = await bed.run(["run", "list"]);
    expect(out).toBe("No run yet.");
    const id = bed.questions.everyId()[0] ?? "";
    await expect(
      bed.run(["question", "show", id], { actor: AGENT }),
    ).resolves.toMatchObject({
      exit: 1,
      out: expect.stringContaining("changed since. Nothing was done."),
    });
  });

  it("waits for the end of what the user allowed, and exits as it ends", async () => {
    const argv = ["task", "new", "/wide", "--wait", "--json"];
    const running = bed.run(argv, { actor: AGENT });
    const { id } = await vi.waitFor(() => {
      const [question] = bed.questions.open();
      expect(question).toBeDefined();
      return { id: question?.id ?? "" };
    });
    await expect(
      bed.run(["question", "answer", id, "yes"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(/^Started "\/wide"/u),
    });
    const { exit, out } = await running;
    expect(exit).toBe(3);
    expect(JSON.parse(out)).toMatchObject({
      runId: expect.any(String),
      run: { status: "suspended" },
    });
  });

  it("says it still works when the time ends before what the user allowed", async () => {
    const running = bed.run(
      ["task", "new", "/widest", "--wait", "--timeout", "3s", "--json"],
      { actor: AGENT },
    );
    await vi.waitFor(() => {
      expect(bed.questions.open()).toHaveLength(1);
    });
    await bed.run([
      "question",
      "answer",
      bed.questions.open()[0]?.id ?? "",
      "yes",
    ]);
    const { exit, err } = await running;
    expect(exit).toBe(5);
    expect(err.split("\n").at(-1)).toMatch(
      /"help":"verdikt run show \w{4} --wait","data":\{[^}]*"runId":"/u,
    );
  });

  it("tells each reader in its own voice what was done", async () => {
    const running = bed.run(["task", "new", "/wide", "--json"], {
      actor: AGENT,
    });
    await vi.waitFor(() => {
      expect(bed.questions.open()).toHaveLength(1);
    });
    const id = bed.questions.open()[0]?.id ?? "";
    await bed.run(["question", "answer", id, "yes"]);
    expect(JSON.parse((await running).out)).toHaveProperty("runId");
    await expect(bed.run(["question", "show", id])).resolves.toMatchObject({
      out: expect.stringMatching(/\nStarted "\/wide"[^{]+$/u),
    });
    const { out } = await bed.run(["question", "show", id, "--json"]);
    expect(JSON.parse(out)).toMatchObject({
      settlement: { data: { runId: expect.any(String) } },
    });
  });

  it("asks before the agent of another task goes on past a step that waits", async () => {
    await bed.createTask({
      id: "0190a3c2-7b1e-7c00-8000-00000000c002",
      sessionId: "0190a3c2-7b1e-7c00-9000-00000000c002",
      prompt: "/same",
    });
    await expect(
      asks([
        "run",
        "next",
        "--session",
        "0190a3c2-7b1e-7c00-9000-00000000c002",
      ]),
    ).resolves.toContain("The flow waits for you to go on");
  });
});
