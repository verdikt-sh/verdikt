import { ofType } from "@nestjs/cqrs";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { AgentCannotLockException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import {
  AGENT_PLUGIN_PORT,
  type AgentPluginPort,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import type { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import type { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import type { StepOutput } from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import {
  SessionRunsOnceException,
  SessionSkillFileMissingException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import type { StepStart } from "@repo/core/modules/session/domain/session/session.types";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import {
  type NewSession,
  type SessionStart,
  SessionService,
} from "@repo/core/modules/session/session.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  FAKE_CODEX,
  fakeCodexCliOf,
  fakeCodexOf,
  fakeMailboxOf,
  fakeShellOf,
} from "@repo/core/test-utils/codex-testing";
import { fakeGrokOf } from "@repo/core/test-utils/grok-testing";
import {
  bootTaskCreation,
  FAKE_CLAUDE,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const CLEAN = { code: 0, signal: null, error: null };
const CRASH = { code: 1, signal: null, error: null };
const SKILL_FILE = "/code/platform/.claude/skills/review/SKILL.md";
const MESSAGE_FILE = `/fake/codex/${SESSION}.message.json`;
const SCHEMA_FILE = `/fake/codex/${SESSION}.schema.json`;

const NEW_SESSION: NewSession = {
  id: SESSION,
  taskId: TASK,
  prompt: "/review the login",
  model: "gpt-5.5",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
};

function stepOf(agent: StepStart["agent"]): StepStart {
  return {
    seq: 1,
    title: null,
    prompt: "/review the login",
    agent,
    model: "gpt-5.5",
    effort: "high",
    instruction: null,
    conversation: { kind: "new" },
    environment: {},
  };
}

describe("SessionAgentService", () => {
  let bed: TaskCreationBed;
  let sessions: SessionService;
  let codex: ReturnType<typeof fakeCodexOf>;
  let recorded: StepOutput[];
  let ended: SessionReplyEndedEvent[];
  let sessionEnds: SessionEndedEvent[];
  let skillFile: string | null;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    codex = fakeCodexOf(bed.module);
    fakeShellOf(bed.module).runnables.add(FAKE_CODEX);
    sessions = bed.module.get(SessionService);
    recorded = [];
    ended = [];
    sessionEnds = [];
    skillFile = SKILL_FILE;
    sessions.answerHooksWith({
      outputs: {
        keysOf: () =>
          Promise.resolve({
            labels: new Map(),
            declared: ["verdict", "pr_url"],
            recorded: recorded.map(({ key }) => key),
          }),
        record: (_sessionId, output) => {
          recorded.push(output);
          return Promise.resolve();
        },
      },
    });
    sessions.skillFilesWith({ fileOf: () => Promise.resolve(skillFile) });
    bed.events.pipe(ofType(SessionReplyEndedEvent)).subscribe((event) => {
      ended.push(event);
    });
    bed.events.pipe(ofType(SessionEndedEvent)).subscribe((event) => {
      sessionEnds.push(event);
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function started(
    agent: StepStart["agent"],
    prompt = NEW_SESSION.prompt,
  ): Promise<SessionStart> {
    await sessions.create(
      { ...NEW_SESSION, prompt },
      { ...stepOf(agent), prompt },
    );
    let start: SessionStart | null = null;
    await sessions.start({ sessionId: SESSION }, (given) => {
      start = given;
      return Promise.resolve(null);
    });
    if (start === null) {
      throw new Error("the session did not start");
    }
    return start;
  }

  function agentsOf() {
    const agents = bed.module.get(AgentProviderService);
    return {
      agents,
      claude: agents.get("claude"),
      codexAgent: agents.get("codex"),
    };
  }

  it("starts a Claude step with claude, as before", async () => {
    const start = await started("claude");

    expect(start.command).toBe(FAKE_CLAUDE.path);
    expect(start.args.slice(-2)).toEqual(["--", "/review the login"]);
  });

  it("starts a Codex step unattended, with the schema of its outputs and the file of its skill", async () => {
    const start = await started("codex");

    expect(start.command).toBe(FAKE_CODEX);
    expect(start.args.slice(0, 5)).toEqual([
      "exec",
      "--skip-git-repo-check",
      "--sandbox",
      "workspace-write",
      "-m",
    ]);
    expect(start.args.slice(-6)).toEqual([
      "--output-schema",
      SCHEMA_FILE,
      "-o",
      MESSAGE_FILE,
      "--",
      `Follow the skill /review: its instructions are in ${SKILL_FILE}. Read that file first, then do what it says with what follows.\n\n/review the login`,
    ]);
    expect(JSON.parse(codex.schemaOf(SESSION) ?? "null")).toMatchObject({
      properties: {
        outputs: { required: ["verdict", "pr_url"] },
      },
    });
  });

  it("still runs a Codex step unattended once Codex can hold a session", async () => {
    const { agents, claude, codexAgent } = agentsOf();
    vi.spyOn(agents, "get").mockReturnValue({
      ...codexAgent,
      sessions: claude.sessions,
    });

    const { command, args } = await started("codex");

    expect(command).toBe(FAKE_CODEX);
    expect(args[0]).toBe("exec");
  });

  it("refuses a locked task to an agent that cannot be kept out of its folder", async () => {
    const { agents, claude } = agentsOf();
    if (claude.sessions === null) {
      throw new Error("Claude has no sessions");
    }
    vi.spyOn(agents, "get").mockReturnValue({
      ...claude,
      sessions: { ...claude.sessions, locksFolder: false },
    });
    await sessions.create(NEW_SESSION, stepOf("claude"));

    await expect(
      sessions.startOf(SESSION, {
        lockOf: () => Promise.resolve({ kind: "folder", folder: "/locked" }),
      }),
    ).rejects.toThrow(AgentCannotLockException);
  });

  describe("with the verdikt command", () => {
    const ran: unknown[] = [];
    const left: unknown[] = [];
    let commanded: TaskCreationBed;

    beforeEach(async () => {
      ran.length = 0;
      left.length = 0;
      commanded = await bootTaskCreation({
        env: {
          VERDIKT_AGENT_COMMAND_EXECUTABLE: "/Applications/Verdikt",
          VERDIKT_COMMAND_CLIENT: "/Applications/cli/verdikt.cjs",
        },
      });
      fakeShellOf(commanded.module).runnables.add(FAKE_CODEX);
      sessions = commanded.module.get(SessionService);
      sessions.skillFilesWith({ fileOf: () => Promise.resolve(SKILL_FILE) });
      sessions.answerHooksWith({
        commands: {
          run: (actor, { text, write }) => {
            ran.push({ actor, text });
            write("done");
            return Promise.resolve();
          },
          ended: (actor) => {
            left.push(actor);
            return Promise.resolve();
          },
        },
      });
    });

    afterEach(async () => {
      await commanded.module.close();
    });

    const actor = { kind: "session", taskId: TASK, sessionId: SESSION };

    it("gives a Codex step the command on its PATH and a mailbox, which acts as that session until it ends", async () => {
      const mailboxes = fakeMailboxOf(commanded.module);
      const { args, env } = await started("codex");

      expect(env.PATH).toMatch(/^\/verdikt\/agent-plugin\/bin(?::|$)/u);
      expect(args[args.indexOf("--add-dir") + 1]).toBe(
        env.VERDIKT_COMMAND_REQUESTS,
      );
      expect(args).not.toContain(env.VERDIKT_COMMAND_ANSWERS);
      await expect(mailboxes.ask(SESSION, "task list")).resolves.toEqual([
        "done",
      ]);
      expect(ran).toEqual([{ actor, text: "task list" }]);

      await sessions.ended(SESSION, CLEAN);

      await expect(mailboxes.ask(SESSION, "task list")).resolves.toBeNull();
      expect(left).toEqual([actor]);
    });

    it("gives a session a person holds with Codex the same command and mailbox, even with its task folder locked, until it ends", async () => {
      const mailboxes = fakeMailboxOf(commanded.module);
      await sessions.create({ ...NEW_SESSION, agent: "codex" });

      const { args, env } = await sessions.startOf(SESSION, {
        lockOf: () => Promise.resolve({ kind: "folder", folder: "/t1" }),
      });

      expect(env.PATH).toMatch(/^\/verdikt\/agent-plugin\/bin(?::|$)/u);
      expect(args.join(" ")).toContain(
        `filesystem={"/t1"="read","${env.VERDIKT_COMMAND_REQUESTS ?? ""}"="write"}`,
      );
      expect(args.join(" ")).toContain("`verdikt help` shows what can be done");
      await expect(mailboxes.ask(SESSION, "task list")).resolves.toEqual([
        "done",
      ]);
      expect(ran).toEqual([{ actor, text: "task list" }]);

      await sessions.ended(SESSION, CLEAN);

      await expect(mailboxes.ask(SESSION, "task list")).resolves.toBeNull();
    });

    it("keeps the command within reach of a Codex whose settings narrow the environment of its shells, with no secret in the arguments", async () => {
      const cli = fakeCodexCliOf(commanded.module);
      cli.settings = cli.settings && {
        ...cli.settings,
        shellEnvironment: { narrows: true, path: "/opt/mine", includeOnly: [] },
      };
      await sessions.create({ ...NEW_SESSION, agent: "codex" });

      const { args, env } = await sessions.startOf(SESSION);

      for (const name of [
        "VERDIKT_COMMAND",
        "VERDIKT_COMMAND_REQUESTS",
        "VERDIKT_COMMAND_ANSWERS",
      ]) {
        expect(args).toContain(
          `shell_environment_policy.set.${name}=${JSON.stringify(env[name])}`,
        );
      }
      expect(args).toContain(
        'shell_environment_policy.set.PATH="/verdikt/agent-plugin/bin:/opt/mine"',
      );
      expect(args.join(" ")).not.toContain(env.VERDIKT_HOOK_TOKEN);
    });

    it("gives a Claude session no mailbox, since it reaches the host itself", async () => {
      await sessions.create(NEW_SESSION);

      const { env } = await sessions.startOf(SESSION);

      expect(env).not.toHaveProperty("VERDIKT_COMMAND_REQUESTS");
    });

    it("gives neither to a Codex step whose task folder is locked, since it can write nowhere", async () => {
      await sessions.create(NEW_SESSION, stepOf("codex"));
      let start: SessionStart | null = null;

      await sessions.start(
        {
          sessionId: SESSION,
          folders: {
            lockOf: () => Promise.resolve({ kind: "folder", folder: "/t1" }),
          },
        },
        (given) => {
          start = given;
          return Promise.resolve(null);
        },
      );

      expect(start).toMatchObject({
        args: expect.not.arrayContaining(["--add-dir"]),
        env: expect.not.objectContaining({
          VERDIKT_COMMAND_REQUESTS: expect.anything(),
        }),
      });
    });
  });

  it("gives a Codex step the command of Verdikt and a token of its own, until it ends", async () => {
    const receiver = bed.module.get<FakeHookReceiverAdapter>(
      HOOK_RECEIVER_PORT,
      { strict: false },
    );
    const { signal: left } = new AbortController();
    vi.spyOn(
      bed.module.get<symbol, AgentPluginPort>(AGENT_PLUGIN_PORT, {
        strict: false,
      }),
      "ensure",
    ).mockResolvedValue({
      folder: "/plugin",
      command: "/plugin/verdikt",
      commandFolder: "/plugin",
    });
    sessions.answerHooksWith({
      tool: (sessionId, { words }) =>
        Promise.resolve({ code: 0, out: words.join(" "), err: sessionId }),
    });

    const { env } = await started("codex");
    const token = env.VERDIKT_HOOK_TOKEN ?? "";

    expect(env).toMatchObject({
      VERDIKT_COMMAND: "/plugin/verdikt",
      VERDIKT_HOOK_URL: expect.any(String),
    });
    await expect(
      receiver.askTool(token, { words: ["list"], left }),
    ).resolves.toEqual({ code: 0, out: "list", err: SESSION });
    await expect(sessions.callerOf(SESSION)).resolves.toEqual({
      taskId: TASK,
      laneId: null,
      agent: "Codex",
    });

    await sessions.ended(SESSION, CLEAN);

    await expect(
      receiver.askTool(token, { words: ["list"], left }),
    ).resolves.toBeNull();
  });

  it("tells what Grok says of the folder a step runs in, and nothing of an agent that says nothing", async () => {
    const grok = fakeGrokOf(bed.module);
    fakeShellOf(bed.module).runnables.add("/usr/bin/grok");
    vi.spyOn(
      bed.module.get(ShellEnvironmentService),
      "locate",
    ).mockResolvedValue("/usr/bin/grok");
    grok.untrusted.add("/code/platform");
    await sessions.create(NEW_SESSION, stepOf("grok"));

    const { noticeIn } = await sessions.startOf(SESSION);

    await expect(noticeIn("/code/platform")).resolves.toContain(
      "Grok does not trust this folder",
    );
    await expect(noticeIn("/code/other")).resolves.toBeNull();
  });

  describe("that goes on from a conversation, or has MCP servers", () => {
    const NEXT = "0190a3c2-7b1e-7c00-9000-000000000002";
    const TOLD = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
    const HOME = "/home/ada";
    const fileOf = (id: string): string =>
      `${HOME}/.codex/sessions/2026/12/28/rollout-2026-12-28T10-00-00-${id}.jsonl`;

    beforeEach(() => {
      const shell = fakeShellOf(bed.module);
      shell.launchEnv = { ...shell.launchEnv, HOME };
      bed.module
        .get<InMemoryConversationStoreAdapter>(CONVERSATION_STORE_PORT, {
          strict: false,
        })
        .write(fileOf(TOLD), "{}\n");
    });

    function told(start: SessionStart, event: string): boolean {
      return bed.module
        .get<FakeHookReceiverAdapter>(HOOK_RECEIVER_PORT, { strict: false })
        .deliver({
          token: start.env.VERDIKT_HOOK_TOKEN ?? "",
          event,
          body: {
            session_id: TOLD,
            transcript_path: fileOf(TOLD),
            last_assistant_message: "Not the closing message.",
          },
        });
    }

    async function nextStart(kind: "reuse" | "fork"): Promise<SessionStart> {
      await sessions.create(
        { ...NEW_SESSION, id: NEXT },
        {
          ...stepOf("codex"),
          seq: 2,
          conversation: { kind, sessionId: SESSION },
        },
      );
      return sessions.startOf(NEXT);
    }

    async function firstEnded(): Promise<void> {
      const start = await started("codex");
      told(start, "SessionStart");
      told(start, "Stop");
      codex.closesWith(SESSION, JSON.stringify({ reply: "Ok.", outputs: {} }));
      await sessions.ended(SESSION, CLEAN);
    }

    it("learns the conversation of a Codex step from its hooks, and its end from its closing message alone", async () => {
      await firstEnded();

      expect(ended).toEqual([
        expect.objectContaining({
          conversationId: TOLD,
          lastAssistantMessage: "Ok.",
        }),
      ]);
      await expect(
        bed.module
          .get(SessionConversationService, { strict: false })
          .placesOf({ sessionIds: [SESSION] }),
      ).resolves.toEqual([
        expect.objectContaining({
          conversationId: TOLD,
          conversationFile: fileOf(TOLD),
        }),
      ]);
    });

    it.each([
      { kind: "reuse", command: "resume" },
      { kind: "fork", command: "fork" },
    ] as const)(
      "goes on from it with session: $kind, in the sandbox of the step",
      async ({ kind, command }) => {
        await firstEnded();

        const { args } = await nextStart(kind);

        expect(args.slice(-4, -1)).toEqual([command, "--", TOLD]);
        expect(args.slice(2, 4)).toEqual(["--sandbox", "workspace-write"]);
      },
    );

    it("refuses to go on from a conversation Codex never told", async () => {
      await started("codex");
      await sessions.ended(SESSION, CLEAN);

      await expect(nextStart("reuse")).rejects.toMatchObject({
        code: "AGENT.CANNOT_PLAY_STEP",
        reason: expect.stringContaining("Codex did not tell Verdikt"),
      });
    });

    it("continues a step that was cut, in its own conversation and without its skill again", async () => {
      const start = await started("codex");
      told(start, "SessionStart");
      await sessions.ended(SESSION, CRASH);

      await sessions.continueStep(SESSION, "Go on.");
      const { args } = await sessions.startOf(SESSION);

      expect(args.slice(-4, -1)).toEqual(["resume", "--", TOLD]);
      expect(args.at(-1)).toMatch(/\n\nGo on\.$/u);
    });

    it.each(["codex", "grok"] as const)(
      "gives the MCP servers of a %s step, with their secret in the environment alone",
      async (agent) => {
        fakeShellOf(bed.module).runnables.add("/fake/bin/grok");
        const closed: string[] = [];
        sessions.toolsWith({
          open: () =>
            Promise.resolve({
              config: JSON.stringify({
                mcpServers: {
                  notes: {
                    type: "http",
                    url: "http://127.0.0.1:47000/mcp/notes",
                    headers: { Authorization: "Bearer ${VERDIKT_MCP_TOKEN}" },
                  },
                },
              }),
              env: { VERDIKT_MCP_TOKEN: "very-secret" },
              workflowScript: null,
              skills: null,
            }),
          close: (id) => {
            closed.push(id);
            return Promise.resolve();
          },
        });

        const { args, env } = await started(agent);

        expect(env.VERDIKT_MCP_TOKEN).toBe("very-secret");
        expect(args.join(" ")).toMatch(/verdikt_notes|--add-dir/u);
        expect(args.join(" ")).not.toContain("very-secret");
        await sessions.ended(SESSION, CLEAN);
        expect(closed).toContain(SESSION);
      },
    );
  });

  it("says Codex is missing when no codex is on the PATH", async () => {
    fakeShellOf(bed.module).runnables.delete(FAKE_CODEX);

    await expect(started("codex")).rejects.toMatchObject({
      code: "AGENT.MISSING",
    });
  });

  it("refuses to start a Codex step whose skill file it cannot find", async () => {
    skillFile = null;

    await expect(started("codex")).rejects.toBeInstanceOf(
      SessionSkillFileMissingException,
    );
  });

  it("gives a step that calls no skill its prompt alone, such as a merge to resolve", async () => {
    skillFile = null;

    const start = await started("codex", "Resolve the conflicts of docs");

    expect(start.args.at(-1)).toBe("Resolve the conflicts of docs");
  });

  it("runs a Codex step once, refusing to start it again", async () => {
    await started("codex");
    await sessions.ended(SESSION, CLEAN);
    await sessions.turn(SESSION, "on");

    await expect(sessions.startOf(SESSION)).rejects.toBeInstanceOf(
      SessionRunsOnceException,
    );
  });

  it("records the outputs of a Codex closing message and ends the reply with it", async () => {
    await started("codex");
    codex.closesWith(
      SESSION,
      JSON.stringify({
        reply: "Looks good.",
        outputs: { verdict: "approve", pr_url: null },
      }),
    );

    await sessions.ended(SESSION, CLEAN);

    expect(recorded).toEqual([{ key: "verdict", value: "approve" }]);
    expect(ended).toEqual([
      expect.objectContaining({
        taskId: TASK,
        sessionId: SESSION,
        lastAssistantMessage: "Looks good.",
        stepIndex: 1,
      }),
    ]);
    expect(codex.keeps(SESSION)).toBe(false);
  });

  it("leaves out an output the step does not declare, and a value an Agent command could not post either", async () => {
    await started("codex");
    codex.closesWith(
      SESSION,
      JSON.stringify({
        reply: "Done.",
        outputs: {
          verdict: "approve",
          branch: "main",
          pr_url: "x".repeat(64 * 1024 + 1),
        },
      }),
    );

    await sessions.ended(SESSION, CLEAN);

    expect(recorded).toEqual([{ key: "verdict", value: "approve" }]);
  });

  it("tells the end of its session, and of no reply, when Codex exits with an error", async () => {
    await started("codex");
    codex.closesWith(
      SESSION,
      JSON.stringify({ reply: "Half done.", outputs: { verdict: "x" } }),
    );

    await sessions.ended(SESSION, CRASH);

    expect(recorded).toEqual([]);
    expect(ended).toEqual([]);
    expect(sessionEnds).toEqual([new SessionEndedEvent(TASK, SESSION, CRASH)]);
    expect(codex.keeps(SESSION)).toBe(false);
  });

  it("ends the reply with no message when the closing message cannot be read", async () => {
    await started("codex");
    codex.closesWith(SESSION, "not json");

    await sessions.ended(SESSION, CLEAN);

    expect(ended).toEqual([
      expect.objectContaining({ lastAssistantMessage: null }),
    ]);
  });

  it("removes the files of a Codex step turned off, publishing nothing", async () => {
    await started("codex");
    codex.closesWith(
      SESSION,
      JSON.stringify({ reply: "Done.", outputs: { verdict: "approve" } }),
    );

    await sessions.turn(SESSION, "off");
    await sessions.ended(SESSION, CLEAN);

    expect(ended).toEqual([]);
    expect(recorded).toEqual([]);
    expect(codex.keeps(SESSION)).toBe(false);
  });

  it("removes the schema of a Codex step whose terminal could not open", async () => {
    await sessions.create(NEW_SESSION, stepOf("codex"));

    await expect(
      sessions.start({ sessionId: SESSION }, () =>
        Promise.reject(new Error("no pty")),
      ),
    ).rejects.toThrow("no pty");

    expect(codex.keeps(SESSION)).toBe(false);
  });

  it("still ends the reply of a Codex step whose files cannot be removed, logging it", async () => {
    await started("codex");
    codex.closesWith(SESSION, JSON.stringify({ reply: "Done.", outputs: {} }));
    codex.failsToDiscard();

    await sessions.ended(SESSION, CLEAN);

    expect(ended).toEqual([
      expect.objectContaining({ lastAssistantMessage: "Done." }),
    ]);
    expect(bed.logger.messages("warn")).toContain(
      "the files of a Codex session could not be removed",
    );
  });

  it("still tells the end of a Codex session that exited with an error and whose files cannot be removed, logging it", async () => {
    await started("codex");
    codex.failsToDiscard();

    await sessions.ended(SESSION, CRASH);

    expect(sessionEnds).toHaveLength(1);
    expect(bed.logger.messages("warn")).toContain(
      "the files of a Codex session could not be removed",
    );
  });

  it("logs a Codex step turned off whose files cannot be removed", async () => {
    await started("codex");
    codex.failsToDiscard();
    await sessions.turn(SESSION, "off");

    await sessions.ended(SESSION, CLEAN);

    expect(ended).toEqual([]);
    expect(bed.logger.messages("warn")).toContain(
      "the files of a Codex session could not be removed",
    );
  });

  it("keeps the terminal error of a Codex step whose schema cannot be removed, logging it", async () => {
    await sessions.create(NEW_SESSION, stepOf("codex"));
    codex.failsToDiscard();

    await expect(
      sessions.start({ sessionId: SESSION }, () =>
        Promise.reject(new Error("no pty")),
      ),
    ).rejects.toThrow("no pty");

    expect(bed.logger.messages("warn")).toContain(
      "the files of a Codex session could not be removed",
    );
  });

  it("logs the outputs of a Codex closing message it has nowhere to record", async () => {
    sessions.answerHooksWith({
      outputs: {
        keysOf: () => Promise.resolve(null),
        record: () => Promise.resolve(),
      },
    });
    await started("codex");
    codex.closesWith(
      SESSION,
      JSON.stringify({ reply: "Done.", outputs: { verdict: "approve" } }),
    );

    await sessions.ended(SESSION, CLEAN);

    expect(bed.logger.messages("warn")).toContain(
      "the outputs of an unattended run could not be recorded",
    );
  });

  it("publishes nothing of its own when a Claude step ends", async () => {
    await started("claude");

    await sessions.ended(SESSION, CLEAN);

    expect(ended).toEqual([]);
    expect(recorded).toEqual([]);
  });
});
