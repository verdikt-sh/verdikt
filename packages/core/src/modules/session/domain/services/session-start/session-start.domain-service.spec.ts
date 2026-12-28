import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import {
  AGENT_INSTRUCTION,
  COMMANDING_AGENT_INSTRUCTION,
} from "@repo/core/modules/session/domain/session/agent-instruction.catalog";
import {
  SessionAggregate,
  type SessionChoices,
} from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  SessionLockNotReadyException,
  SessionMemberTaskGoneException,
  SessionTaskPutDownException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const AT = new Date("2026-11-16T10:00:00.000Z");
const HOOKS = "http://127.0.0.1:53124";
const EVENTS = [
  "UserPromptSubmit",
  "PreToolUse",
  "PermissionRequest",
  "PostToolUse",
  "PostToolUseFailure",
  "Notification",
  "Elicitation",
  "Stop",
  "StopFailure",
  "SessionEnd",
  "SubagentStop",
];

function session(
  choices: Partial<SessionChoices> = {},
  prompt = "Fix the login",
): SessionAggregate {
  return SessionAggregate.create({
    id: "0190a3c2-7b1e-7c00-9000-000000000001",
    taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
    conversationId: CONVERSATION,
    prompt,
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
    at: AT,
    ...choices,
  });
}

const builder = new SessionStartDomainService();

function settingsOf(args: string[]): unknown {
  return JSON.parse(args[args.indexOf("--settings") + 1] ?? "null");
}

describe("SessionStartDomainService", () => {
  it("carries the settings of the account beside its own, and none for the terminal's", () => {
    const accountSettings = {
      apiKeyHelper: "",
      env: { ANTHROPIC_API_KEY: "" },
    };
    const options = {
      effort: null,
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    };

    const args = builder.argumentsOf(session(), {
      ...options,
      accountSettings,
    });

    expect(
      JSON.parse(args[args.indexOf("--settings") + 1] ?? ""),
    ).toStrictEqual(accountSettings);
    expect(
      builder.argumentsOf(session(), { ...options, accountSettings: {} }),
    ).not.toContain("--settings");
  });

  it("calls the skill a flow run froze, from the run's own plugin, whose files it may read", () => {
    const options = {
      effort: "high",
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: ["/plugins/acme"],
      mcpConfig: null,
      workflowScript: null,
      skills: { folder: "/runs/r1", skills: ["judge", "acme:research"] },
      hasCommand: false,
    } as const;

    const args = builder.argumentsOf(
      session({}, "/judge the diff\n\nand /judge"),
      options,
    );

    expect(args.join(" ")).toContain(
      "--plugin-dir /plugins/acme --plugin-dir /runs/r1",
    );
    expect(JSON.parse(args[args.indexOf("--settings") + 1] ?? "")).toEqual({
      permissions: { allow: ["Read(//runs/r1/**)"] },
    });
    expect(args.at(-1)).toBe("/verdikt-flow:judge the diff\n\nand /judge");
    const promptOf = (prompt: string) =>
      builder.argumentsOf(session({}, prompt), options).at(-1);
    expect(promptOf("/acme:research")).toBe("/verdikt-flow:acme__research");
    expect(promptOf("/judgement day")).toBe("/judgement day");
  });

  it("imposes the conversation's id on a first start, and gives the prompt last, after --", () => {
    expect(
      builder.argumentsOf(session(), {
        effort: "high",
        fastMode: false,
        hooksUrl: null,
        hookEvents: [],
        theme: null,
        accountSettings: {},
        lockedFolder: null,
        pluginDirs: [],
        mcpConfig: null,
        workflowScript: null,
        skills: null,
        hasCommand: false,
      }),
    ).toEqual([
      "--session-id",
      CONVERSATION,
      "--model",
      "opus",
      "--effort",
      "high",
      "--append-system-prompt",
      AGENT_INSTRUCTION,
      "--",
      "Fix the login",
    ]);
  });

  it("hands Claude Code the MCP servers its step was granted, and none otherwise", () => {
    const config = '{"mcpServers":{"linear":{"type":"http"}}}';

    const args = builder.argumentsOf(session(), {
      effort: null,
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: config,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });

    expect(args).toContain("--mcp-config");
    expect(args[args.indexOf("--mcp-config") + 1]).toBe(config);
    expect(args).not.toContain("--strict-mcp-config");
  });

  it("hands Claude Code each plugin folder in order, on a first start and on a resume", () => {
    const options = {
      effort: null,
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [
        "/data/organisation-plugins/northwind/agent-skills",
        "/data/agent-plugin",
      ],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    };
    const started = session();
    started.start(AT);

    expect(builder.argumentsOf(session(), options)).toEqual([
      "--session-id",
      CONVERSATION,
      "--model",
      "opus",
      "--plugin-dir",
      "/data/organisation-plugins/northwind/agent-skills",
      "--plugin-dir",
      "/data/agent-plugin",
      "--append-system-prompt",
      AGENT_INSTRUCTION,
      "--",
      "Fix the login",
    ]);
    expect(builder.argumentsOf(started, options)).toEqual([
      "--resume",
      CONVERSATION,
      "--model",
      "opus",
      "--plugin-dir",
      "/data/organisation-plugins/northwind/agent-skills",
      "--plugin-dir",
      "/data/agent-plugin",
      "--append-system-prompt",
      AGENT_INSTRUCTION,
    ]);
  });

  it("resumes the conversation once a start went through, with the same choices and no prompt", () => {
    const started = session({ permissionMode: "ask" });
    started.start(AT);

    expect(
      builder.argumentsOf(started, {
        effort: "max",
        fastMode: true,
        hooksUrl: null,
        hookEvents: [],
        theme: null,
        accountSettings: {},
        lockedFolder: null,
        pluginDirs: [],
        mcpConfig: null,
        workflowScript: null,
        skills: null,
        hasCommand: false,
      }),
    ).toEqual([
      "--resume",
      CONVERSATION,
      "--permission-mode",
      "default",
      "--model",
      "opus",
      "--effort",
      "max",
      "--settings",
      '{"fastMode":true}',
      "--append-system-prompt",
      AGENT_INSTRUCTION,
    ]);
  });

  it.each([
    ["own", []],
    ["ask", ["--permission-mode", "default"]],
    ["accept-edits", ["--permission-mode", "acceptEdits"]],
    ["auto", ["--permission-mode", "auto"]],
    ["full-access", ["--permission-mode", "bypassPermissions"]],
  ] as const)(
    "passes the permission mode %s as %j",
    (permissionMode, flags) => {
      const args = builder.argumentsOf(session({ permissionMode }), {
        effort: null,
        fastMode: false,
        hooksUrl: null,
        hookEvents: [],
        theme: null,
        accountSettings: {},
        lockedFolder: null,
        pluginDirs: [],
        mcpConfig: null,
        workflowScript: null,
        skills: null,
        hasCommand: false,
      });

      expect(args.slice(2, -6)).toEqual(flags);
    },
  );

  it("leaves --effort out when the installation accepts no effort", () => {
    const args = builder.argumentsOf(session({ model: "haiku" }), {
      effort: null,
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });

    expect(args).not.toContain("--effort");
    expect(args).toEqual([
      "--session-id",
      CONVERSATION,
      "--model",
      "haiku",
      "--append-system-prompt",
      AGENT_INSTRUCTION,
      "--",
      "Fix the login",
    ]);
  });

  it("passes one --settings for the fast mode only when it is accepted", () => {
    const fast = builder.argumentsOf(session({ fastMode: true }), {
      effort: "high",
      fastMode: true,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });
    const refused = builder.argumentsOf(session({ fastMode: true }), {
      effort: "high",
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });

    expect(fast.filter((arg) => arg === "--settings")).toHaveLength(1);
    expect(fast[fast.indexOf("--settings") + 1]).toBe('{"fastMode":true}');
    expect(refused).not.toContain("--settings");
  });

  it("passes the theme it is given in the one --settings, and none when it is given none", () => {
    const themed = builder.argumentsOf(session(), {
      effort: "high",
      fastMode: true,
      hooksUrl: null,
      hookEvents: [],
      theme: "auto",
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });
    const plain = builder.argumentsOf(session(), {
      effort: "high",
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });

    expect(themed.filter((arg) => arg === "--settings")).toHaveLength(1);
    expect(themed[themed.indexOf("--settings") + 1]).toBe(
      '{"fastMode":true,"theme":"auto"}',
    );
    expect(plain).not.toContain("--settings");
  });

  describe("with the verdikt command", () => {
    const given = {
      effort: null,
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      lockedFolder: null,
      pluginDirs: ["/data/agent-plugin"],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: true,
      accountSettings: {},
    };

    it("says so in the text the agent receives, and lets it run without Claude Code asking first", () => {
      const args = builder.argumentsOf(session(), given);

      expect(args[args.indexOf("--append-system-prompt") + 1]).toBe(
        COMMANDING_AGENT_INSTRUCTION,
      );
      expect(settingsOf(args)).toEqual({
        permissions: { allow: ["Bash(verdikt)", "Bash(verdikt *)"] },
      });
    });

    it("keeps it out of the sandbox of a locked folder, which stops it from reaching Verdikt", () => {
      const args = builder.argumentsOf(session(), {
        ...given,
        lockedFolder: "/worktrees/platform/t1",
      });

      expect(settingsOf(args)).toMatchObject({
        permissions: {
          deny: ["Edit(//worktrees/platform/t1/**)"],
          allow: ["Bash(verdikt)", "Bash(verdikt *)"],
        },
        sandbox: { excludedCommands: ["verdikt", "verdikt *"] },
      });
    });
  });

  it("locks the folder it is given against edits, in one Edit rule and in a sandbox that leaves the network open, in the one --settings", () => {
    const folder =
      "/worktrees/platform/ship-the-sync/.verdikt/tasks/ship-the-sync";
    const args = builder.argumentsOf(session(), {
      effort: "high",
      fastMode: true,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: folder,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });

    expect(args.filter((arg) => arg === "--settings")).toHaveLength(1);
    const settings: unknown = JSON.parse(
      args[args.indexOf("--settings") + 1] ?? "",
    );
    expect(settings).toEqual({
      fastMode: true,
      permissions: {
        deny: [`Edit(/${folder}/**)`],
      },
      sandbox: {
        enabled: true,
        allowUnsandboxedCommands: false,
        failIfUnavailable: true,
        filesystem: { denyWrite: [folder] },
        network: { allowedDomains: ["*"] },
      },
    });
  });

  it("lets a workflow session call the Workflow tool and read its copy, beside the lock's Edit rule, in the one --settings", () => {
    const folder =
      "/worktrees/platform/ship-the-sync/.verdikt/tasks/ship-the-sync";
    const copy = "/data/verdikt/workflows/run-1/0/ship-deep.js";
    const args = builder.argumentsOf(session(), {
      effort: "high",
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: folder,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: copy,
      skills: null,
      hasCommand: false,
    });

    const settings: unknown = JSON.parse(
      args[args.indexOf("--settings") + 1] ?? "",
    );
    expect(settings).toEqual({
      permissions: {
        deny: [`Edit(/${folder}/**)`],
        allow: ["Workflow", `Read(/${copy})`],
      },
      sandbox: {
        enabled: true,
        allowUnsandboxedCommands: false,
        failIfUnavailable: true,
        filesystem: { denyWrite: [folder] },
        network: { allowedDomains: ["*"] },
      },
    });
  });

  it("gives a workflow session without a locked folder only the Workflow rule", () => {
    const copy = "/data/verdikt/workflows/run-1/0/ship-deep.js";
    const args = builder.argumentsOf(session(), {
      effort: "high",
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: copy,
      skills: null,
      hasCommand: false,
    });

    const settings: unknown = JSON.parse(
      args[args.indexOf("--settings") + 1] ?? "",
    );
    expect(settings).toEqual({
      permissions: { allow: ["Workflow", `Read(/${copy})`] },
    });
  });

  it("declares the eleven hooks in the one --settings, each posting to its own path with the token read from the environment", () => {
    const args = builder.argumentsOf(session(), {
      effort: "high",
      fastMode: true,
      hooksUrl: HOOKS,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });

    expect(args.filter((arg) => arg === "--settings")).toHaveLength(1);
    const settings: unknown = JSON.parse(
      args[args.indexOf("--settings") + 1] ?? "",
    );
    expect(settings).toEqual({
      fastMode: true,
      hooks: Object.fromEntries(
        EVENTS.map((event) => [
          event,
          [
            {
              hooks: [
                {
                  type: "http",
                  url: `${HOOKS}/hook/${event}`,
                  headers: { Authorization: "Bearer $VERDIKT_HOOK_TOKEN" },
                  allowedEnvVars: ["VERDIKT_HOOK_TOKEN"],
                  timeout: 2,
                },
              ],
            },
          ],
        ]),
      ),
    });
  });

  it("declares the versioned hooks it is given after the ten, and no other", () => {
    const args = builder.argumentsOf(session(), {
      effort: "high",
      fastMode: false,
      hooksUrl: HOOKS,
      hookEvents: ["UserPromptExpansion"],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });

    const settings = z
      .object({ hooks: z.record(z.string(), z.unknown()) })
      .parse(JSON.parse(args[args.indexOf("--settings") + 1] ?? ""));
    expect(Object.keys(settings.hooks)).toEqual([
      ...EVENTS,
      "UserPromptExpansion",
    ]);
    expect(settings.hooks.UserPromptExpansion).toEqual([
      {
        hooks: [
          {
            type: "http",
            url: `${HOOKS}/hook/UserPromptExpansion`,
            headers: { Authorization: "Bearer $VERDIKT_HOOK_TOKEN" },
            allowedEnvVars: ["VERDIKT_HOOK_TOKEN"],
            timeout: 2,
          },
        ],
      },
    ]);
  });

  it("leaves the fast mode out of the hooks' --settings when it is not accepted", () => {
    const args = builder.argumentsOf(session({ fastMode: true }), {
      effort: "high",
      fastMode: false,
      hooksUrl: HOOKS,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });

    const settings: unknown = JSON.parse(
      args[args.indexOf("--settings") + 1] ?? "",
    );
    expect(settings).not.toHaveProperty("fastMode");
    expect(settings).toHaveProperty("hooks.Stop");
  });

  it("appends the agent instruction after the one --settings, before --, on a first start and on a resume", () => {
    const options = {
      effort: "high",
      fastMode: true,
      hooksUrl: HOOKS,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    } as const;
    const first = builder.argumentsOf(session(), options);
    const started = session();
    started.start(AT);
    const resumed = builder.argumentsOf(started, options);

    expect(first.slice(-5, -2)).toEqual([
      first[first.indexOf("--settings") + 1],
      "--append-system-prompt",
      AGENT_INSTRUCTION,
    ]);
    expect(first.slice(-2)).toEqual(["--", "Fix the login"]);
    expect(resumed.slice(-3)).toEqual([
      resumed[resumed.indexOf("--settings") + 1],
      "--append-system-prompt",
      AGENT_INSTRUCTION,
    ]);
    expect(
      [first, resumed].map(
        (args) => args.filter((arg) => arg === "--append-system-prompt").length,
      ),
    ).toEqual([1, 1]);
  });

  it("keeps a prompt that starts with a dash after --, whole", () => {
    const prompt = "--help me\n\n- first\n- second";

    const args = builder.argumentsOf(session({}, prompt), {
      effort: "high",
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    });

    expect(args.slice(-2)).toEqual(["--", prompt]);
  });

  describe("a step start", () => {
    const options = {
      effort: "high",
      fastMode: false,
      hooksUrl: null,
      hookEvents: [],
      theme: null,
      accountSettings: {},
      lockedFolder: null,
      pluginDirs: [],
      mcpConfig: null,
      workflowScript: null,
      skills: null,
      hasCommand: false,
    } as const;
    const step = {
      seq: 1,
      title: null,
      prompt: "/implement add a button",
      agent: "claude",
      model: "sonnet",
      effort: "low",
      instruction: "End with the marker.",
      conversation: { kind: "new" },
      environment: {},
    } as const;
    const EARLIER = "9c2e4d1a-5b6f-4a7c-8d9e-0f1a2b3c4d5e";

    it("starts a new conversation on the step's prompt, not the session's, without a frozen system prompt", () => {
      const first = session({}, "add a button");
      first.prepareStep(step, AT);

      expect(builder.argumentsOf(first, options)).toEqual([
        "--session-id",
        CONVERSATION,
        "--model",
        "sonnet",
        "--effort",
        "high",
        "--append-system-prompt",
        `${AGENT_INSTRUCTION}\n\nEnd with the marker.`,
        "--system-prompt-snapshot",
        "off",
        "--",
        "/implement add a button",
      ]);
    });

    it("resumes the conversation with the step's prompt last, after --", () => {
      const resumed = session({}, "add a button");
      resumed.start(AT);
      resumed.prepareStep({ ...step, instruction: null }, AT);

      expect(builder.argumentsOf(resumed, options)).toEqual([
        "--resume",
        CONVERSATION,
        "--model",
        "sonnet",
        "--effort",
        "high",
        "--append-system-prompt",
        AGENT_INSTRUCTION,
        "--system-prompt-snapshot",
        "off",
        "--",
        "/implement add a button",
      ]);
    });

    it("keeps the step's instruction on a resume once its prompt is consumed, and gives no prompt", () => {
      const resumed = session({}, "add a button");
      resumed.prepareStep(step, AT);
      resumed.start(AT);
      resumed.consumePrompt(AT);

      expect(builder.argumentsOf(resumed, options).slice(6)).toEqual([
        "--append-system-prompt",
        `${AGENT_INSTRUCTION}\n\nEnd with the marker.`,
        "--system-prompt-snapshot",
        "off",
      ]);
    });

    it("first starts a step that reuses the earlier conversation by resuming it", () => {
      const reusing = session({}, "add a button");
      reusing.prepareStep(step, AT);
      reusing.resumeConversation(
        { kind: "reuse", conversationId: EARLIER },
        AT,
      );

      expect(reusing.conversationId).toBe(EARLIER);
      expect(builder.argumentsOf(reusing, options).slice(0, 2)).toEqual([
        "--resume",
        EARLIER,
      ]);
      expect(builder.argumentsOf(reusing, options).slice(-2)).toEqual([
        "--",
        "/implement add a button",
      ]);
    });

    it("first starts a step that forks the earlier conversation under its own id", () => {
      const forking = session({}, "add a button");
      forking.prepareStep(step, AT);
      forking.resumeConversation({ kind: "fork", conversationId: EARLIER }, AT);

      expect(forking.conversationId).toBe(CONVERSATION);
      expect(builder.argumentsOf(forking, options).slice(0, 5)).toEqual([
        "--resume",
        EARLIER,
        "--fork-session",
        "--session-id",
        CONVERSATION,
      ]);
    });

    it("resumes its own conversation once a forked step has started", () => {
      const forked = session({}, "add a button");
      forked.prepareStep(step, AT);
      forked.resumeConversation({ kind: "fork", conversationId: EARLIER }, AT);
      forked.start(AT);
      forked.consumePrompt(AT);

      expect(builder.argumentsOf(forked, options).slice(0, 3)).toEqual([
        "--resume",
        CONVERSATION,
        "--model",
      ]);
    });
  });
});

describe("SessionStartDomainService.lockedFolderOf", () => {
  it("locks nothing for a task of this member", () => {
    expect(builder.lockedFolderOf("task-1", { kind: "none" })).toBeNull();
  });

  it("locks the task folder of a picked-up task", () => {
    expect(
      builder.lockedFolderOf("task-1", { kind: "folder", folder: "/work/a" }),
    ).toBe("/work/a");
  });

  it("refuses a picked-up task whose folder is not known yet, rather than start it unlocked", () => {
    expect(() =>
      builder.lockedFolderOf("task-1", { kind: "folder", folder: null }),
    ).toThrow(SessionLockNotReadyException);
  });

  it.each([
    { reason: "put-down", refusal: SessionTaskPutDownException },
    { reason: "archived", refusal: SessionMemberTaskGoneException },
    { reason: "gone", refusal: SessionMemberTaskGoneException },
  ] as const)(
    "refuses a task that is $reason, before it reads its folder",
    ({ reason, refusal }) => {
      const lock = { kind: "refused", reason } as const;

      expect(() => builder.lockedFolderOf("task-1", lock)).toThrow(refusal);
      expect(() => {
        builder.refuseIfRefused("task-1", lock);
      }).toThrow(refusal);
    },
  );

  it.each([{ kind: "none" }, { kind: "folder", folder: null }] as const)(
    "refuses nothing yet for the lock $kind",
    (lock) => {
      expect(() => {
        builder.refuseIfRefused("task-1", lock);
      }).not.toThrow();
    },
  );
});
