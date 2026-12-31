import type {
  AgentEffort,
  AgentHooks,
  AgentPrintRequest,
  AgentStart,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  GrokMissingException,
  GrokModelNotListedException,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import { type GrokBed, grokBed } from "@repo/core/test-utils/grok-testing";
import { shownInNotification } from "@repo/core/test-utils/notification-body";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LONG_HOME =
  "/Users/ada/Library/Application Support/northwind-traders/accounts/work-profile/home-folder";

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
  playsStepPrompt: false,
  stepInstruction: null,
  hasCommand: false,
  accountEnv: {},
  lockedFolder: null,
  hooks: null,
  requestsFolder: null,
  mailboxCommand: null,
  pluginFolders: [],
  mcpConfig: null,
  workflowScript: null,
  skillsFolder: null,
};

const EARLIER = "0190a3c2-7b1e-7c00-9000-00000000000e";

const SERVERS_ROOT = "/home/ada/.grok/workspaces/verdikt";

const SERVERS = JSON.stringify({
  mcpServers: {
    notes: {
      type: "http",
      url: "http://127.0.0.1:47000/mcp/notes",
      headers: { Authorization: "Bearer ${VERDIKT_MCP_TOKEN}" },
    },
  },
});

const STEP: Partial<AgentStart> = {
  isStep: true,
  playsStepPrompt: true,
  stepInstruction: "Return it.",
  hasCommand: true,
  hooks: HOOKS,
};

const COMMAND_RULE = ["--allow", "Bash(verdikt *)"];

const PLUGIN = ["--plugin-dir", "/fake/grok-plugin"];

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

describe("GrokService", () => {
  let bed: GrokBed;

  function refusal(folder: string, conversation: AgentStart["conversation"]) {
    return bed.service
      .agent()
      .sessions?.steps.refusalIn({ folder, accountEnv: {} }, conversation);
  }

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

  function played(start: Partial<AgentStart> = {}) {
    return launched({ ...STEP, ...start });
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

  it("lets a resumed conversation keep the plugin it was created with", async () => {
    const { args, tellsStatus } = await launched({
      hooks: HOOKS,
      conversation: { kind: "resume", id: CONVERSATION },
    });

    expect(tellsStatus).toBe(true);
    expect(args).not.toContain("--plugin-dir");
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
  });

  it.each([
    [true, "signed-in"],
    [false, "signed-out"],
    [null, "unknown"],
  ] as const)("reads a sign-in of %s as %s", async (signedIn, state) => {
    bed.grok.signedIn = signedIn;

    await expect(bed.service.agent().signIn?.state()).resolves.toBe(state);
  });

  it("lets a step run the command of Verdikt without asking, and nothing else", async () => {
    const step = await played({ permissionMode: "ask" });
    const held = await launched({ hasCommand: true, permissionMode: "ask" });

    expect(step.args).toEqual([
      "--session-id",
      CONVERSATION,
      "--permission-mode",
      "default",
      ...COMMAND_RULE,
      ...PLUGIN,
      ...PROMPT,
    ]);
    expect(held.args).not.toContain("Bash(verdikt *)");
  });

  it("keeps a step out of a locked task folder with the sandbox that writes nowhere", async () => {
    const { args } = await played({
      permissionMode: "full-access",
      lockedFolder: "/work/repo",
    });

    expect(args[args.indexOf("--sandbox") + 1]).toBe("read-only");
    expect((await played()).args).not.toContain("--sandbox");
    expect(bed.service.agent().sessions).toMatchObject({
      locksFolder: false,
      steps: { locksFolder: true },
    });
  });

  it("prints an answer with its instructions in the prompt, deletes the conversation it left, and writes no title", async () => {
    const { print } = bed.service.agent();
    bed.grok.printAnswer = "It broke";

    await expect(
      print?.answer({ ...PRINT, env: { GROK_HOME: "/accounts/work" } }),
    ).resolves.toBe("It broke");

    expect(print?.writesTitles).toBe(false);
    expect(bed.grok.prints).toMatchObject([
      {
        env: { GROK_HOME: "/accounts/work" },
        timeoutMs: 1000,
        maxBytes: 100,
        signal: null,
      },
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

  describe("a step that goes on from a conversation, or has MCP servers", () => {
    const fork = { kind: "fork", from: EARLIER, id: "minted" } as const;
    const resume = { kind: "resume", id: EARLIER } as const;

    beforeEach(() => {
      bed.shell.launchEnv = { ...bed.shell.launchEnv, HOME: "/home/ada" };
      bed.grok.heldIn(EARLIER, {
        folder: "/work/repo",
        addedFolders: [`${SERVERS_ROOT}/first`],
        sandbox: "off",
      });
    });

    it.each([
      { conversation: resume, flags: ["--resume", EARLIER], plugin: [] },
      {
        conversation: fork,
        flags: ["--resume", EARLIER, "--fork-session"],
        plugin: PLUGIN,
      },
    ])(
      "goes on with $flags, with what the step asks in the prompt, since the conversation keeps its first instruction",
      async ({ conversation, flags, plugin }) => {
        const { args } = await played({ conversation });

        expect(args).toEqual([
          ...flags,
          ...COMMAND_RULE,
          ...plugin,
          "--rules",
          "Say hi.",
          "--",
          expect.stringMatching(
            /no longer applies[^]*Return it\.\n\nFix the login$/u,
          ),
        ]);
      },
    );

    it.each([
      { first: "off", lockedFolder: "/t1", needed: "read-only" },
      { first: "read-only", lockedFolder: null, needed: "off" },
    ])(
      "refuses a conversation that started in the sandbox $first when the step needs $needed, and lets a person go on with it",
      async ({ first, lockedFolder, needed }) => {
        bed.grok.heldIn(EARLIER, {
          folder: "/work/repo",
          addedFolders: [],
          sandbox: first,
        });

        await expect(
          played({ lockedFolder, conversation: resume }),
        ).rejects.toThrow(`${first}, and this step needs ${needed}`);
        await expect(
          launched({ lockedFolder, conversation: resume }),
        ).resolves.toBeDefined();
      },
    );

    it("goes on from a conversation of an earlier version, whose sandbox still wrote", async () => {
      bed.grok.heldIn(EARLIER, {
        folder: "/work/repo",
        addedFolders: [],
        sandbox: "workspace",
      });

      await expect(played({ conversation: resume })).resolves.toBeDefined();
    });

    it("refuses another folder than the first one of the conversation", async () => {
      await expect(refusal("/work/repo", resume)).resolves.toBeNull();
      await expect(refusal("/work/lane", resume)).resolves.toBe(
        "Give this step session: new. Grok keeps a conversation in the folder it started in, /work/repo, and this step runs in another one.",
      );
    });

    it("refuses a folder Grok would first ask to trust, whatever the conversation", async () => {
      bed.grok.untrusted.add("/work/repo");
      const fresh = { kind: "new", id: CONVERSATION } as const;

      for (const conversation of [fresh, resume, fork]) {
        await expect(refusal("/work/repo", conversation)).resolves.toBe(
          "Run grok --trust once in the main folder of the repository, close Grok, then retry the step. Grok asks whether you trust this folder before it starts, so this step did not start.",
        );
      }
    });

    it("refuses when Grok does not say whether it trusts the folder, and says to retry rather than to trust it", async () => {
      bed.grok.tellsTrust = false;

      for (const conversation of [resume, fork]) {
        const said = await refusal("/work/repo", conversation);

        expect(said).toContain("retry the step");
        expect(said).not.toContain("--trust");
      }
      await expect(played({ mcpConfig: SERVERS })).rejects.toThrow(
        "did not say whether it trusts",
      );
    });

    it("waits longer for that answer in a step, which nobody watches, than for a person", async () => {
      const asked = vi.spyOn(bed.grok, "isTrusted");

      await played({ mcpConfig: SERVERS });
      await launched({ mcpConfig: SERVERS });
      await refusal("/work/repo", resume);

      expect(asked.mock.calls.map(([, { timeoutMs }]) => timeoutMs)).toEqual([
        20_000, 3000, 20_000,
      ]);
    });

    it("gives the servers of a new conversation in a folder of its own, the token in the environment alone", async () => {
      const { args } = await played({ mcpConfig: SERVERS });
      const folder = `${SERVERS_ROOT}/${CONVERSATION}`;

      expect(args[args.indexOf("--add-dir") + 1]).toBe(folder);
      expect(bed.grok.keptServers).toEqual(new Map([[folder, SERVERS]]));
    });

    it("rewrites the servers of an earlier conversation where it reads them, and empties them for a step without any", async () => {
      const first = `${SERVERS_ROOT}/first`;

      const { args } = await played({
        conversation: resume,
        mcpConfig: SERVERS,
      });
      expect(args).not.toContain("--add-dir");
      expect(bed.grok.keptServers.get(first)).toBe(SERVERS);

      await played({ conversation: resume });
      expect(bed.grok.keptServers.get(first)).toBe('{"mcpServers":{}}');
    });

    it("refuses servers to a conversation that started without any", async () => {
      bed.grok.heldIn(EARLIER, {
        folder: "/work/repo",
        addedFolders: [],
        sandbox: "off",
      });

      await expect(
        played({ conversation: resume, mcpConfig: SERVERS }),
      ).rejects.toThrow("only to a conversation that had some from its start");
    });

    it("says how to trust the folder of the servers when Grok does not, in a step and in a session", async () => {
      bed.grok.untrusted.add(SERVERS_ROOT);
      const said = `Once, in a terminal, run cd "${SERVERS_ROOT}" && grok --trust, close Grok, then retry the step. Grok reads the MCP servers of a step only in a folder you trust.`;

      await expect(played({ mcpConfig: SERVERS })).rejects.toThrow(said);
      await expect(launched({ mcpConfig: SERVERS })).rejects.toThrow(said);
      await expect(played()).resolves.toBeDefined();
    });

    it("keeps that command whole in a notification, which cuts a long sentence, with a long folder path", async () => {
      bed.shell.launchEnv = { ...bed.shell.launchEnv, HOME: LONG_HOME };
      const root = `${LONG_HOME}/.grok/workspaces/verdikt`;
      bed.grok.untrusted.add(root);

      const said = await played({ mcpConfig: SERVERS }).then(
        () => "",
        (error: unknown) => (error instanceof Error ? error.message : ""),
      );

      expect(shownInNotification(said)).toContain(
        `cd "${root}" && grok --trust, `,
      );
    });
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
