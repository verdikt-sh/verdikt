import type {
  AgentChoice,
  AgentHooks,
  AgentStart,
  AgentStartConversation,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import type { CodexSettings } from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import {
  CodexMissingException,
  CodexModelNotListedException,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import { type CodexBed, codexBed } from "@repo/core/test-utils/codex-testing";
import { shownInNotification } from "@repo/core/test-utils/notification-body";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LONG_FOLDER =
  "/Users/ada/Documents/clients/northwind-traders/platform/repositories/storefront-and-back-office-monorepo-main";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";

const HOOKS: AgentHooks = {
  url: "http://127.0.0.1:53124",
  tokenVariable: "VERDIKT_HOOK_TOKEN",
  commandVariable: "VERDIKT_COMMAND",
};

const ASKS_THE_PERSON = ["-a", "on-request", "-c", 'approvals_reviewer="user"'];

const STANDARD = ["-c", 'service_tier="default"'];

const INSTRUCTION = [
  ...STANDARD,
  "-c",
  String.raw`developer_instructions="Say \"hi\".\n\nVerdikt speed: default from 2026-01-01T00:00:00.000Z"`,
];

const RESUMED = [
  ...STANDARD,
  "-c",
  String.raw`developer_instructions="Say \"hi\"."`,
];

const START: AgentStart = {
  conversation: { kind: "new", id: "minted-by-verdikt" },
  prompt: "Fix the login",
  model: "default",
  permissionMode: "own",
  instruction: 'Say "hi".',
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

const OWN: CodexSettings = {
  instructions: null,
  model: null,
  serviceTier: null,
  sandboxMode: null,
  permissionProfile: null,
  writableRoots: [],
  networkAccess: false,
  ownServer: false,
  credentialStore: null,
  shellEnvironment: { narrows: false, path: null, includeOnly: [] },
  foldersKnown: [],
};

const SERVERS = JSON.stringify({
  mcpServers: {
    notes: {
      type: "http",
      url: "http://127.0.0.1:47000/mcp/notes",
      headers: { Authorization: "Bearer ${VERDIKT_MCP_TOKEN}" },
    },
  },
});

const MCP_OPTION =
  'mcp_servers.verdikt_notes={url="http://127.0.0.1:47000/mcp/notes",bearer_token_env_var="VERDIKT_MCP_TOKEN",default_tools_approval_mode="approve"}';

const EVENTS = [
  "SessionStart",
  "UserPromptSubmit",
  "PermissionRequest",
  "PreToolUse",
  "PostToolUse",
  "SubagentStop",
  "Stop",
  "Interrupt",
  "SessionEnd",
];

describe("CodexService", () => {
  let bed: CodexBed;

  beforeEach(() => {
    bed = codexBed();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function launched(
    start: Partial<AgentStart> = {},
    choice: Pick<AgentChoice, "model" | "effort"> & { fastMode?: boolean } = {
      model: "default",
      effort: "high",
    },
  ) {
    const { sessions } = bed.service.agent();
    if (sessions === null) {
      throw new TypeError("Codex holds no session");
    }
    const ready = await sessions.prepare({ fastMode: false, ...choice });
    return ready.launch({
      ...START,
      model: choice.model,
      ...start,
    });
  }

  it("starts with the settings of the user, the instruction, and the prompt last after --", async () => {
    await expect(launched()).resolves.toEqual({
      command: "/usr/bin/codex",
      args: [...INSTRUCTION, "--", "Fix the login"],
      env: {},
      tellsStatus: false,
    });
  });

  it.each([
    { mode: "own", flags: [] },
    { mode: "ask", flags: ["-s", "read-only", ...ASKS_THE_PERSON] },
    {
      mode: "accept-edits",
      flags: ["-s", "workspace-write", ...ASKS_THE_PERSON],
    },
    { mode: "auto", flags: ["--approve-for-me"] },
    { mode: "full-access", flags: ["-s", "danger-full-access", "-a", "never"] },
  ] as const)("asks Codex for $flags in the mode $mode", async (row) => {
    const { args } = await launched({ permissionMode: row.mode });

    expect(args).toEqual([...row.flags, ...INSTRUCTION, "--", "Fix the login"]);
  });

  it("passes a listed model with the nearest effort it takes, and refuses one Codex does not list", async () => {
    const { args } = await launched({}, { model: "gpt-5.5", effort: "max" });

    expect(args.slice(0, 4)).toEqual([
      "-m",
      "gpt-5.5",
      "-c",
      'model_reasoning_effort="xhigh"',
    ]);
    await expect(
      launched({}, { model: "opus", effort: "high" }),
    ).rejects.toThrow(CodexModelNotListedException);
  });

  it("keeps the instructions of the user's own settings, before the one of Verdikt", async () => {
    bed.cli.settings = { ...OWN, instructions: "Answer in haiku." };

    const { args } = await launched({ prompt: null });

    expect(args).toContain(
      String.raw`developer_instructions="Answer in haiku.\n\nSay \"hi\"."`,
    );
  });

  it("leaves the user's instructions alone when Codex does not tell them", async () => {
    bed.cli.settings = null;

    const { args } = await launched();

    expect(args.join(" ")).not.toContain("developer_instructions");
  });

  it("starts a model in fast mode, or at the standard speed the user chose here over the speed of their settings", async () => {
    bed.cli.settings = { ...OWN, serviceTier: "fast" };
    const choice = { model: "gpt-5.5", effort: "high" } as const;

    const fast = await launched({}, { ...choice, fastMode: true });
    const standard = await launched({}, choice);

    expect(fast.args).toContain('service_tier="priority"');
    expect(fast.args.join(" ")).toContain("Verdikt speed: priority from");
    expect(standard.args).toContain('service_tier="default"');
    await expect(
      bed.service.agent().models?.list({ fresh: true }),
    ).resolves.toMatchObject({
      models: [{ supportsFastMode: false }, { supportsFastMode: true }],
    });
  });

  it("does not say the speed of a first turn the user may still change", async () => {
    const { args } = await launched({ prompt: null });

    expect(args).toContain('service_tier="default"');
    expect(args.join(" ")).not.toContain("Verdikt speed");
  });

  it("goes back to a known conversation, and lets the user pick an unknown one", async () => {
    const known = await launched({
      conversation: { kind: "resume", id: CONVERSATION },
      prompt: null,
    });
    const unknown = await launched({
      conversation: { kind: "resume", id: null },
      prompt: null,
    });

    expect(known.args).toEqual(["resume", ...RESUMED, "--", CONVERSATION]);
    expect(unknown.args).toEqual(["resume", ...RESUMED]);
  });

  it("subscribes to the events of a session with hooks Codex trusts, without the address or the token in the arguments", async () => {
    const { args, tellsStatus } = await launched({
      hooks: HOOKS,
    });

    expect(tellsStatus).toBe(true);
    expect(args.filter((arg) => /^hooks\.[A-Z]/u.test(arg))).toEqual(
      EVENTS.map(
        (event) =>
          `hooks.${event}=[{${event === "PreToolUse" ? 'matcher="request_user_input",' : ""}hooks=[{type="command",command="\\"$VERDIKT_COMMAND\\" hook ${event}",timeout=2}]}]`,
      ),
    );
    expect(args.find((arg) => arg.startsWith("hooks.state="))).toContain(
      '"/<session-flags>/config.toml:Stop:0:0"={trusted_hash="sha256:Stop"}',
    );
    expect(args.join(" ")).not.toContain("53124");
    expect(args.join(" ")).not.toContain("bypass");
  });

  it("keeps the verdikt command within reach of a Codex whose settings give its shells fewer variables", async () => {
    bed.cli.settings = {
      ...OWN,
      shellEnvironment: { narrows: true, path: "/opt/mine", includeOnly: [] },
    };

    const { args } = await launched({
      mailboxCommand: {
        folder: "/plugin/bin",
        env: { VERDIKT_COMMAND: "/plugin/verdikt" },
      },
    });

    expect(args).toContain(
      'shell_environment_policy.set.VERDIKT_COMMAND="/plugin/verdikt"',
    );
    expect(args).toContain(
      'shell_environment_policy.set.PATH="/plugin/bin:/opt/mine"',
    );
  });

  it("gives the MCP servers of a session as options, with the name of the variable that holds the token", async () => {
    const { args } = await launched({ mcpConfig: SERVERS });

    expect(args).toContain(MCP_OPTION);
  });

  const STEP = {
    isStep: true,
    playsStepPrompt: true,
    stepInstruction: "Return it.",
  };

  it.each([
    { conversation: { kind: "resume", id: CONVERSATION } as const },
    {
      conversation: { kind: "fork", from: CONVERSATION, id: "minted" } as const,
    },
  ])(
    "says in the prompt what a step asks when it goes on from a conversation, which keeps its first instruction: $conversation.kind",
    async ({ conversation }) => {
      const { args } = await launched({ ...STEP, conversation });

      expect(args[0]).toBe(conversation.kind);
      expect(args.slice(-3)).toEqual([
        "--",
        CONVERSATION,
        expect.stringMatching(
          /no longer applies[^]*Return it\.\n\nFix the login$/u,
        ),
      ]);
    },
  );

  it("says it once, in its instructions, to a step that starts a conversation", async () => {
    const { args } = await launched(STEP);

    expect(args.at(-1)).toBe("Fix the login");
    expect(args.join(" ")).toContain("developer_instructions");
  });

  it("does not start a step without the settings it could not read, which would hide its instruction and its command", async () => {
    bed.cli.settings = null;

    await expect(launched(STEP)).rejects.toMatchObject({
      code: "AGENT.CANNOT_PLAY_STEP",
      reason: expect.stringMatching(/settings.* retry the step/u) as string,
    });
  });

  it("waits longer for the hooks and the settings of a step, which nobody watches, than for a person", async () => {
    vi.useFakeTimers();
    const trust = Promise.withResolvers<"given">();
    const settings = Promise.withResolvers<CodexSettings>();
    bed.cli.trust = trust.promise;
    vi.spyOn(bed.cli, "ownSettings").mockReturnValue(settings.promise);

    const step = launched({ ...STEP, hooks: HOOKS });
    await vi.advanceTimersByTimeAsync(15_000);
    trust.resolve("given");
    settings.resolve(OWN);

    await expect(step).resolves.toMatchObject({ tellsStatus: true });
  });

  describe("before a step", () => {
    const place = { folder: "/work/repo", accountEnv: {} };
    const conversation = { kind: "new", id: CONVERSATION } as const;

    function refusal(from: AgentStartConversation = conversation) {
      return bed.service.agent().sessions?.steps.refusalIn(place, from);
    }

    it.each([
      { kind: "resume", id: CONVERSATION },
      { kind: "fork", from: CONVERSATION, id: "minted-by-verdikt" },
    ] as const)(
      "refuses to $kind a conversation of an earlier version, which was told to end another way and never records an output",
      async (from) => {
        bed.cli.settings = { ...OWN, foldersKnown: ["/work/repo"] };
        await expect(refusal(from)).resolves.toBeNull();

        bed.files.ranOnce = [CONVERSATION];

        await expect(refusal(from)).resolves.toBe(
          "Retry the step, or start the flow again when the step goes on from the one before it. This conversation began in an earlier version of Verdikt, which played the steps of Codex another way, so this step cannot go on from it.",
        );
      },
    );

    it("looks for that conversation in the home of the account too", async () => {
      bed.cli.settings = { ...OWN, foldersKnown: ["/work/repo"] };
      const asked = vi.spyOn(bed.files, "ranWithNobodyThere");

      await bed.service
        .agent()
        .sessions?.steps.refusalIn(
          { ...place, accountEnv: { CODEX_HOME: "/accounts/work" } },
          { kind: "resume", id: CONVERSATION },
        );

      expect(asked).toHaveBeenCalledWith(CONVERSATION, [
        "/accounts/work/sessions",
        bed.conversation.folder(),
      ]);
    });

    it("refuses a folder Codex would first ask to trust, saying how to answer it once for the repository", async () => {
      bed.files.trusts({
        folders: ["/work/repo/lane", "/work/repo"],
        mainFolder: "/work/repo",
      });

      await expect(refusal()).resolves.toBe(
        'Once, in a terminal, run cd "/work/repo" && codex, answer its question, close Codex, then retry the step. Codex asks whether you trust this folder before it starts, so this step did not start.',
      );
    });

    it("keeps that command whole in a notification, which cuts a long sentence, with a long folder path", async () => {
      bed.files.trusts({ folders: [LONG_FOLDER], mainFolder: LONG_FOLDER });

      const said = await refusal();

      expect(shownInNotification(said ?? "")).toContain(
        `cd "${LONG_FOLDER}" && codex, `,
      );
    });

    it.each(["/work/repo/lane", "/work/repo"])(
      "lets it start once the user answered for %s",
      async (known) => {
        bed.files.trusts({
          folders: ["/work/repo/lane", "/work/repo"],
          mainFolder: "/work/repo",
        });
        bed.cli.settings = { ...OWN, foldersKnown: [known] };

        await expect(refusal()).resolves.toBeNull();
      },
    );

    it("refuses when Codex does not tell whether it trusts the folder, and says to retry", async () => {
      bed.cli.settings = null;

      await expect(refusal()).resolves.toMatch(/settings.* retry the step/u);
    });

    it("leaves a missing Codex to its start, which says it", async () => {
      bed.shell.runnables.clear();
      await expect(refusal()).resolves.toBeNull();
    });
  });

  it("starts without hooks when Codex does not say how it trusts them", async () => {
    bed.cli.trust = Promise.resolve("refused");

    const { args, tellsStatus } = await launched({ hooks: HOOKS });

    expect(tellsStatus).toBe(false);
    expect(args.join(" ")).not.toContain("hooks.");
  });

  it("waits three seconds at most for that answer, then uses it for the next session", async () => {
    vi.useFakeTimers();
    const answer = Promise.withResolvers<"given">();
    bed.cli.trust = answer.promise;

    const first = launched({ hooks: HOOKS });
    await vi.advanceTimersByTimeAsync(3000);

    await expect(first).resolves.toMatchObject({ tellsStatus: false });
    answer.resolve("given");
    await vi.advanceTimersByTimeAsync(0);
    await expect(launched({ hooks: HOOKS })).resolves.toMatchObject({
      tellsStatus: true,
    });
    expect(bed.cli.asked.filter((asked) => asked === "trust")).toHaveLength(1);
  });

  it("removes at start the files an earlier version kept of its steps, and starts all the same when it cannot", async () => {
    bed.files.hasLeftovers = true;

    await bed.service.onApplicationBootstrap();

    expect(bed.files.hasLeftovers).toBe(false);
    vi.spyOn(bed.files, "discardLeftovers").mockRejectedValue(
      new Error("the disk is busy"),
    );
    await expect(bed.service.onApplicationBootstrap()).resolves.toBeUndefined();
  });

  it("asks nothing but its version until its models are wanted", async () => {
    const agent = bed.service.agent();

    await expect(agent.find()).resolves.toEqual({
      path: "/usr/bin/codex",
      version: "0.154.0",
    });
    await agent.find();
    await expect(agent.models?.list({ fresh: false })).resolves.toMatchObject({
      models: [{ value: "default", isDefault: true }],
      complete: false,
    });

    expect(bed.cli.asked).toEqual([]);
  });

  it("lists its models behind the one of the user's settings, with the efforts Verdikt knows, and reads them once per binary", async () => {
    const agent = bed.service.agent();

    const { models, complete } = (await agent.models?.list({
      fresh: true,
    })) ?? { models: [], complete: false };
    await agent.models?.list({ fresh: true });

    expect(complete).toBe(true);
    expect(models.map(({ value }) => value)).toEqual(["default", "gpt-5.5"]);
    expect(models[1]).toMatchObject({
      effortLevels: ["low", "medium", "high", "xhigh", "ultra"],
    });
    expect(bed.cli.asked.filter((asked) => asked === "models")).toHaveLength(1);
    bed.files.answersVersion("codex-cli 0.155.0");
    await agent.models?.list({ fresh: true });
    expect(bed.cli.asked.filter((asked) => asked === "models")).toHaveLength(2);
  });

  it("says when codex answers no version, and refuses to start without codex", async () => {
    bed.files.answersVersion("");
    await expect(bed.service.agent().find()).resolves.toMatchObject({
      version: null,
    });

    bed.shell.runnables.clear();
    await expect(launched()).rejects.toThrow(CodexMissingException);
  });

  it.each([
    [true, "signed-in"],
    [false, "signed-out"],
    [null, "unknown"],
  ] as const)("reads a sign-in of %s as %s", async (signedIn, state) => {
    bed.cli.signedIn = signedIn;

    await expect(bed.service.agent().signIn?.state()).resolves.toBe(state);
  });

  function skillsIn(folder = "/work/repo") {
    const source = bed.service.agent().sessions?.skills?.source;
    if (source?.from !== "agent") {
      throw new TypeError("codex tells its skills itself");
    }
    return source.list(folder);
  }

  describe("the skills of a folder", () => {
    const REVIEW = {
      name: "review",
      description: "Read a diff.",
      file: "/review/SKILL.md",
    };

    it("are the ones the program tells, the project's apart, one per name", async () => {
      bed.cli.skills = [
        { ...REVIEW, scope: "repo" },
        { ...REVIEW, scope: "user" },
        { ...REVIEW, name: "tdd", scope: "user" },
      ];

      await expect(skillsIn()).resolves.toEqual([
        { ...REVIEW, level: "project" },
        { ...REVIEW, name: "tdd", level: "personal" },
      ]);
    });

    it("are asked once for two readers at the same time, and again for the next", async () => {
      await Promise.all([skillsIn(), skillsIn(), skillsIn("/other")]);
      await skillsIn();

      expect(bed.cli.asked).toEqual([
        "skills /work/repo",
        "skills /other",
        "skills /work/repo",
      ]);
    });

    it("are none without the program, and unknown when it gives no answer", async () => {
      bed.cli.skills = null;
      await expect(skillsIn()).resolves.toBeNull();

      bed.shell.runnables.clear();
      await expect(skillsIn()).resolves.toEqual([]);
    });
  });
});
