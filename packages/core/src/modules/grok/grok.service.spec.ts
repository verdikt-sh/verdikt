import type {
  AgentEffort,
  AgentHooks,
  AgentPrintRequest,
  AgentStart,
  AgentUnattendedRun,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  GrokMissingException,
  GrokModelNotListedException,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import { type GrokBed, grokBed } from "@repo/core/test-utils/grok-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";

const HOOKS: AgentHooks = {
  url: "http://127.0.0.1:53124",
  tokenVariable: "VERDIKT_HOOK_TOKEN",
  commandVariable: "VERDIKT_COMMAND",
};

const START: AgentStart = {
  conversation: { kind: "new", id: CONVERSATION },
  prompt: "Fix the login",
  model: "default",
  permissionMode: "own",
  instruction: "Say hi.",
  isStep: false,
  hasCommand: false,
  accountEnv: {},
  lockedFolder: null,
  hooks: null,
  requestsFolder: null,
  pluginFolders: [],
  mcpConfig: null,
  workflowScript: null,
  skillsFolder: null,
};

const RUN: AgentUnattendedRun = {
  runId: CONVERSATION,
  prompt: "/review the login",
  skillFile: "/work/repo/.claude/skills/review/SKILL.md",
  instruction: "Say hi.",
  outputs: ["plan"],
  model: "default",
  effort: "high",
  permissionMode: "ask",
  lockedFolder: null,
  requestsFolder: null,
};

const PRINT: AgentPrintRequest = {
  size: "medium",
  system: "Write a report",
  answerLanguage: "English",
  prompt: "The app froze",
  timeoutMs: 1000,
  queue: "report",
  env: {},
  maxBytes: 100,
  isolated: true,
  signal: null,
};

const PROMPT = ["--rules", "Say hi.", "--", "Fix the login"];

function assistantLine(text: string): string {
  return JSON.stringify({
    role: "assistant",
    message: { content: [{ type: "text", text }] },
  });
}

describe("GrokService", () => {
  let bed: GrokBed;

  beforeEach(() => {
    bed = grokBed();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function launched(
    start: Partial<AgentStart> = {},
    choice: { model: string; effort: AgentEffort } = {
      model: "default",
      effort: "high",
    },
  ) {
    const { sessions } = bed.service.agent();
    if (sessions === null) {
      throw new TypeError("Grok holds no session");
    }
    const ready = await sessions.prepare({ ...choice, fastMode: false });
    return ready.launch({ ...START, model: choice.model, ...start });
  }

  async function unattended(run: Partial<AgentUnattendedRun> = {}) {
    const runs = bed.service.agent().unattended;
    if (runs === null) {
      throw new TypeError("Grok runs no step");
    }
    return {
      launch: await runs.start({ ...RUN, ...run }),
      closing: () => runs.closingMessage(CONVERSATION),
    };
  }

  it("starts the conversation Verdikt names with the settings of the user, the instruction, and the prompt last after --", async () => {
    await expect(launched()).resolves.toEqual({
      command: "/usr/bin/grok",
      args: ["--session-id", CONVERSATION, ...PROMPT],
      env: {},
      tellsStatus: false,
    });
  });

  it.each([
    { mode: "own", flags: [], env: {} },
    {
      mode: "ask",
      flags: ["--permission-mode", "default"],
      env: { GROK_AUTO_PERMISSION_MODE: "false" },
    },
    {
      mode: "accept-edits",
      flags: ["--permission-mode", "default", "--allow", "Edit(./**)"],
      env: { GROK_AUTO_PERMISSION_MODE: "false" },
    },
    { mode: "auto", flags: ["--permission-mode", "auto"], env: {} },
    {
      mode: "full-access",
      flags: ["--permission-mode", "bypassPermissions"],
      env: {},
    },
  ] as const)("asks Grok for $flags in the mode $mode", async (row) => {
    const { args, env } = await launched({ permissionMode: row.mode });

    expect(args).toEqual([
      "--session-id",
      CONVERSATION,
      ...row.flags,
      ...PROMPT,
    ]);
    expect(env).toEqual(row.env);
  });

  it("gives a listed model and the nearest effort it takes in the environment alone, and refuses one Grok does not list", async () => {
    const { args, env } = await launched(
      {},
      { model: "grok-4.7", effort: "max" },
    );

    expect(env).toEqual({
      GROK_CONFIG:
        '{"models":{"default":"grok-4.7","default_reasoning_effort":"xhigh"}}',
    });
    expect(args.join(" ")).not.toMatch(/grok-4\.7|--effort|--model/u);
    await expect(
      launched({}, { model: "opus", effort: "high" }),
    ).rejects.toThrow(GrokModelNotListedException);
  });

  it("goes back to a known conversation, forks one under a name Grok gives, and starts afresh without one", async () => {
    const known = await launched({
      conversation: { kind: "resume", id: CONVERSATION },
      prompt: null,
    });
    const forked = await launched({
      conversation: { kind: "fork", from: CONVERSATION, id: "minted" },
    });
    const unknown = await launched({
      conversation: { kind: "resume", id: null },
    });

    expect(known.args).toEqual([
      "--resume",
      CONVERSATION,
      "--rules",
      "Say hi.",
    ]);
    expect(forked.args).toEqual([
      "--resume",
      CONVERSATION,
      "--fork-session",
      ...PROMPT,
    ]);
    expect(unknown.args).toEqual(["--rules", "Say hi."]);
  });

  it("subscribes to the events of a session with a plugin of Verdikt, which holds neither the address nor the token", async () => {
    const { args, tellsStatus } = await launched({ hooks: HOOKS });

    expect(tellsStatus).toBe(true);
    expect(args.slice(2, 4)).toEqual(["--plugin-dir", "/fake/grok-plugin"]);
    expect(bed.grok.keptHooks).toContainEqual({
      event: "Stop",
      command: '"$VERDIKT_COMMAND" hook Stop',
      timeoutSeconds: 2,
    });
    expect(JSON.stringify([bed.grok.keptHooks, args])).not.toContain("53124");
  });

  it("starts without hooks when their plugin cannot be written", async () => {
    bed.grok.keepsHooks = false;

    const { args, tellsStatus } = await launched({ hooks: HOOKS });

    expect(tellsStatus).toBe(false);
    expect(args).not.toContain("--plugin-dir");
  });

  it("waits three seconds at most for the models", async () => {
    vi.useFakeTimers();
    vi.spyOn(bed.grok, "listedModels").mockReturnValue(
      new Promise(() => undefined),
    );

    const start = launched({}, { model: "grok-4.7", effort: "max" });
    await vi.advanceTimersByTimeAsync(3000);

    await expect(start).resolves.toMatchObject({
      env: { GROK_CONFIG: expect.stringContaining('"max"') as string },
    });
  });

  it("asks nothing but its version until its models are wanted, then keeps the last list it read", async () => {
    const agent = bed.service.agent();

    await expect(agent.find()).resolves.toEqual({
      path: "/usr/bin/grok",
      version: "2.0.25",
    });
    await expect(agent.models?.list({ fresh: false })).resolves.toMatchObject({
      models: [{ value: "default", isDefault: true }],
      complete: false,
    });
    expect(bed.grok.asked).toEqual([]);

    await expect(agent.models?.list({ fresh: true })).resolves.toMatchObject({
      models: [
        { value: "default" },
        {
          value: "grok-4.7",
          effortLevels: ["low", "medium", "high", "xhigh"],
        },
        { value: "composer-2.5", effortLevels: [] },
      ],
      complete: true,
    });
    vi.spyOn(bed.grok, "listedModels").mockResolvedValue(null);
    await expect(agent.models?.list({ fresh: true })).resolves.toMatchObject({
      models: [{}, { value: "grok-4.7" }, {}],
      complete: false,
    });
  });

  it("says when grok answers no version, and refuses to start without grok", async () => {
    bed.grok.version = null;
    await expect(bed.service.agent().find()).resolves.toMatchObject({
      version: null,
    });

    bed.shell.runnables.clear();
    await expect(launched()).rejects.toThrow(GrokMissingException);
    await expect(unattended()).rejects.toThrow(GrokMissingException);
  });

  it.each([
    [true, "signed-in"],
    [false, "signed-out"],
    [null, "unknown"],
  ] as const)("reads a sign-in of %s as %s", async (signedIn, state) => {
    bed.grok.signedIn = signedIn;

    await expect(bed.service.agent().signIn?.state()).resolves.toBe(state);
  });

  it.each([
    { mode: "ask", lockedFolder: null, sandbox: ["--sandbox", "workspace"] },
    { mode: "full-access", lockedFolder: null, sandbox: [] },
    {
      mode: "full-access",
      lockedFolder: "/work/repo",
      sandbox: ["--sandbox", "read-only"],
    },
  ] as const)(
    "runs a step of the mode $mode, locked to $lockedFolder, with $sandbox and no one to ask",
    async ({ mode, lockedFolder, sandbox }) => {
      const { launch } = await unattended({
        permissionMode: mode,
        lockedFolder,
      });

      expect(launch.args.slice(0, -4)).toEqual([
        "--session-id",
        CONVERSATION,
        "--permission-mode",
        "bypassPermissions",
        ...sandbox,
      ]);
      expect(launch.args.at(-3)).toMatch(
        /^Say hi\.[\s\S]*"outputs":\{"plan":"<text, or null>"\}/u,
      );
      expect(launch.env).toEqual({
        GROK_CONFIG: '{"models":{"default_reasoning_effort":"high"}}',
      });
      expect(launch.args.at(-2)).toBe("--single");
      expect(launch.args.at(-1)).toMatch(/^Follow the skill \/review: /u);
    },
  );

  it.each([
    ['{"reply":"Done.","outputs":{"plan":"ship"}}'],
    ['Here it is:\n```json\n{"reply":"Done.","outputs":{"plan":"ship"}}\n```'],
  ])(
    "reads the closing message of a step from its last reply: %s",
    async (text) => {
      const { closing } = await unattended();
      bed.grok.wrote(CONVERSATION, [
        assistantLine("I start."),
        assistantLine(text),
      ]);

      await expect(closing()).resolves.toEqual({
        message: { reply: "Done.", outputs: { plan: "ship" } },
        problem: null,
      });
    },
  );

  it("says before a step that Grok leaves out the instructions of the project, only in a folder it does not trust", async () => {
    const runs = bed.service.agent().unattended;
    bed.grok.untrusted.add("/work/repo");

    await expect(runs?.noticeIn("/work/repo")).resolves.toContain("AGENTS.md");
    await expect(runs?.noticeIn("/work/trusted")).resolves.toBeNull();

    bed.shell.runnables.clear();
    await expect(runs?.noticeIn("/work/repo")).resolves.toBeNull();
  });

  it("prints an answer with its instructions in the prompt, deletes the conversation it left, and writes no title", async () => {
    const { print } = bed.service.agent();
    bed.grok.printAnswer = "It broke";

    await expect(print?.answer(PRINT)).resolves.toBe("It broke");

    expect(print?.writesTitles).toBe(false);
    expect(bed.grok.prints).toMatchObject([
      { timeoutMs: 1000, maxBytes: 100, signal: null },
    ]);
    const [asked] = bed.grok.prints;
    expect(asked?.prompt).toMatch(
      /Write a report[\s\S]*Answer in English\.[\s\S]*The app froze$/u,
    );
    expect(bed.grok.deleted).toEqual([asked?.conversationId]);
  });

  it("prints nothing without grok, or once the answer is not wanted", async () => {
    const { print } = bed.service.agent();

    await expect(
      print?.answer({ ...PRINT, signal: AbortSignal.abort() }),
    ).resolves.toBeNull();
    bed.shell.runnables.clear();
    await expect(print?.answer(PRINT)).resolves.toBeNull();
    expect(bed.grok.prints).toEqual([]);
  });

  it("says when a step left no closing message, or one that cannot be read", async () => {
    const { closing } = await unattended();
    await expect(closing()).resolves.toEqual({
      message: null,
      problem: "Grok wrote no closing message",
    });

    vi.spyOn(bed.grok, "conversationLines").mockRejectedValue(new Error("no"));
    await expect(closing()).resolves.toMatchObject({ message: null });
  });

  function skillsIn(folder = "/work/repo") {
    const source = bed.service.agent().sessions?.skills?.source;
    if (source?.from !== "agent") {
      throw new TypeError("grok tells its skills itself");
    }
    return source.list(folder);
  }

  describe("the skills of a folder", () => {
    const REVIEW = { name: "review", description: "Read a diff.", file: null };

    it("are the ones the program tells, the project's apart, one per name", async () => {
      bed.grok.skills = [
        { ...REVIEW, source: "project" },
        { ...REVIEW, source: "user" },
        { ...REVIEW, name: "tdd", source: "user" },
      ];

      await expect(skillsIn()).resolves.toEqual([
        { ...REVIEW, level: "project" },
        { ...REVIEW, name: "tdd", level: "personal" },
      ]);
    });

    it("are asked once for two readers at the same time, and again for the next", async () => {
      await Promise.all([skillsIn(), skillsIn(), skillsIn("/other")]);
      await skillsIn();

      expect(bed.grok.asked).toEqual([
        "skills /work/repo",
        "skills /other",
        "skills /work/repo",
      ]);
    });

    it("are none without the program, and unknown when it gives no answer", async () => {
      bed.grok.skills = null;
      await expect(skillsIn()).resolves.toBeNull();

      bed.shell.runnables.clear();
      await expect(skillsIn()).resolves.toEqual([]);
    });
  });
});
