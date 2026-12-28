import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { CoreAnswers } from "@repo/host/test/core-answers";
import type { PreparedStart, StartTool } from "@repo/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000e101";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000e101";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };

function tool(name: string): StartTool {
  return {
    name,
    script: `${name}.py`,
    language: "py",
    description: null,
    secrets: name === "videos/search" ? ["API_KEY"] : [],
    confirm: "none",
    helpers: [],
    loadsOutside: false,
    reason: "new",
    fingerprint: `print of ${name}`,
    content: `# The script of ${name}.\n`,
    diff: null,
    changedBy: null,
    changedAt: null,
  };
}

const NOTHING: PreparedStart = {
  flow: null,
  permissionMode: null,
  refused: null,
  missing: [],
  missingAgents: [],
  secrets: [],
  signIns: [],
  questions: [],
  tools: null,
  flowTrusts: [],
};

const ONE_TOOL: PreparedStart = {
  ...NOTHING,
  tools: {
    branch: "next",
    questions: [tool("videos/search")],
    canLeaveOut: true,
    secrets: [],
  },
};

const FLOW_TRUST: PreparedStart = {
  ...ONE_TOOL,
  tools: {
    branch: "next",
    questions: [tool("videos/search"), tool("videos/cut")],
    canLeaveOut: true,
    secrets: [],
  },
  flowTrusts: [
    {
      flow: "ship",
      level: "project",
      path: ".verdikt/flows/ship.yaml",
      reason: "branch",
      branch: "next",
      base: "main",
      content: "trust-tools: true\n",
      diff: null,
      changedBy: null,
      changedAt: null,
      tools: ["videos/cut"],
      fingerprint: "print of ship",
    },
  ],
};

describe("the tools a start may run", () => {
  let bed: CommandBed;
  let core: CoreAnswers;

  beforeEach(async () => {
    bed = await bootCommands();
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "Find it" });
    core = new CoreAnswers(bed.services, {
      prepareFlow: ONE_TOOL,
      trustFlow: 1,
    });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it.each([
    { argv: ["task", "new", "Say hi"] },
    { argv: ["session", "new", "Say hi", "--task", "e101"] },
  ])("are read and refused before $argv starts", async ({ argv }) => {
    const refused = await bed.run(argv);
    expect(refused.exit).toBe(1);
    expect(refused.err).toContain("# The script of videos/search.");
    expect(refused.err).toContain("receives the secrets API_KEY");
    expect(refused.err).toContain("videos/search (tool)");
    expect(refused.err).toContain("--without-tools");
    core.set("prepareFlow", NOTHING);
    await expect(bed.run(argv)).resolves.toMatchObject({ exit: 0 });
  });

  it("are left out, or asked for one by one, when the words say so", async () => {
    await expect(
      bed.run(["task", "new", "Say hi", "--without-tools"]),
    ).resolves.toMatchObject({ exit: 0 });
    core.set("prepareFlow", FLOW_TRUST);
    const asked = await bed.run(["task", "new", "Say hi", "--ask-for-tools"]);
    expect(asked.exit).toBe(1);
    expect(asked.err).toContain("videos/cut (tool)");
    await expect(
      bed.run(["task", "new", "Hi", "--ask-for-tools", "--without-tools"]),
    ).resolves.toMatchObject({ exit: 0 });
    expect(core.askedOf("createTask")).toMatchObject([
      { withoutTools: ["videos/search"], askToolsOf: [] },
      { withoutTools: ["videos/search", "videos/cut"], askToolsOf: ["ship"] },
    ]);
  });

  it("are not left out of a flow whose step runs one", async () => {
    core.set("prepareFlow", {
      ...ONE_TOOL,
      tools: { ...ONE_TOOL.tools, canLeaveOut: false },
    });
    const refused = await bed.run(["task", "new", "Hi", "--without-tools"]);
    expect(refused.exit).toBe(2);
    expect(refused.err).toContain("cannot be left out");
  });

  it("are shown whole to the user an agent asks, with the flow that trusts its own", async () => {
    core.set("prepareFlow", FLOW_TRUST);
    await expect(
      bed.run(["flow", "trust"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3 });
    const id = bed.questions.open()[0]?.id ?? "";
    const { exit, err } = await bed.run(["question", "answer", id, "yes"]);
    expect(exit).toBe(2);
    expect(err).toContain("# The script of videos/search.");
    expect(err).toContain("# The script of videos/cut.");
    expect(err).toContain("trust-tools: true");
    await expect(
      bed.run(["question", "answer", id, "yes", "--yes"]),
    ).resolves.toMatchObject({ exit: 0 });
    expect(core.askedOf("trustFlow")).toMatchObject([
      {
        questions: [],
        tools: [
          { name: "videos/search", fingerprint: "print of videos/search" },
        ],
        flowTrusts: [{ flow: "ship", fingerprint: "print of ship" }],
      },
    ]);
  });
});
