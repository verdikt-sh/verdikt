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
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { SessionSkillFileMissingException } from "@repo/core/modules/session/domain/session/session.exceptions";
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
  takesCommands,
  WITH_COMMAND,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const CLEAN = { code: 0, signal: null, error: null };
const CRASH = { code: 1, signal: null, error: null };
const OTHER = "0190a3c2-7b1e-7c00-9000-000000000003";
const SKILL_FILE = "/code/platform/.claude/skills/review/SKILL.md";
const SKILL_PROMPT = `Follow the skill /review: its instructions are in ${SKILL_FILE}. Read that file first, then do what it says with what follows.\n\n/review the login`;
const STEP = "End with the done line.";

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
    model: agent === "codex" ? "gpt-5.5" : "default",
    effort: "high",
    instruction: STEP,
    conversation: { kind: "new" },
    environment: {},
  };
}

describe("SessionAgentService", () => {
  let bed: TaskCreationBed;
  let sessions: SessionService;
  let ended: SessionReplyEndedEvent[];
  let sessionEnds: SessionEndedEvent[];
  let skillFile: string | null;

  beforeEach(async () => {
    bed = await bootTaskCreation({ env: WITH_COMMAND });
    fakeShellOf(bed.module).runnables.add(FAKE_CODEX);
    sessions = bed.module.get(SessionService);
    ended = [];
    sessionEnds = [];
    skillFile = SKILL_FILE;
    sessions.skillFilesWith({ fileOf: () => Promise.resolve(skillFile) });
    takesCommands(bed.module);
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
    return { agents, claude: agents.get("claude") };
  }

  it("starts a Claude step with claude, as before", async () => {
    const start = await started("claude");

    expect(start.command).toBe(FAKE_CLAUDE.path);
    expect(start.args.slice(-2)).toEqual(["--", "/review the login"]);
  });

  it("starts a Codex step in a session that is held, on the file of its skill, and is told of it", async () => {
    const start = await started("codex");

    expect(start.command).toBe(FAKE_CODEX);
    expect(start.args).not.toContain("exec");
    expect(start.args.slice(-2)).toEqual(["--", SKILL_PROMPT]);
    expect(start.args.join(" ")).toContain(STEP);
    expect(start.tellsStatus).toBe(true);
  });

  it("refuses a locked task to an agent that cannot be kept out of its folder", async () => {
    const { agents, claude } = agentsOf();
    if (claude.sessions === null) {
      throw new Error("Claude has no sessions");
    }
    vi.spyOn(agents, "get").mockReturnValue({
      ...claude,
      sessions: {
        ...claude.sessions,
        steps: { ...claude.sessions.steps, locksFolder: false },
      },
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
      commanded = await bootTaskCreation({ env: WITH_COMMAND });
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
      expect(args).toContain(
        `sandbox_workspace_write.writable_roots=["${env.VERDIKT_COMMAND_REQUESTS ?? ""}"]`,
      );
      expect(args.join(" ")).not.toContain(env.VERDIKT_COMMAND_ANSWERS);
      await expect(mailboxes.ask(SESSION, "task list")).resolves.toEqual([
        "done",
      ]);
      expect(ran).toEqual([{ actor, text: "task list" }]);

      await sessions.ended(SESSION, CLEAN);

      await expect(mailboxes.ask(SESSION, "task list")).resolves.toBeNull();
      expect(left).toEqual([actor]);
    });

    it.each([
      { held: "a session a person holds", step: null },
      { held: "a step", step: stepOf("codex") },
    ])(
      "gives $held with Codex the same command and mailbox, even with its task folder locked, until it ends",
      async ({ step }) => {
        const mailboxes = fakeMailboxOf(commanded.module);
        await (step === null
          ? sessions.create({ ...NEW_SESSION, agent: "codex" })
          : sessions.create(NEW_SESSION, step));

        const { args, env } = await sessions.startOf(SESSION, {
          lockOf: () => Promise.resolve({ kind: "folder", folder: "/t1" }),
        });

        expect(env.PATH).toMatch(/^\/verdikt\/agent-plugin\/bin(?::|$)/u);
        expect(args.join(" ")).toContain(
          `filesystem={"/t1"="read","${env.VERDIKT_COMMAND_REQUESTS ?? ""}"="write"}`,
        );
        expect(args.join(" ")).toContain(
          "`verdikt help` shows what can be done",
        );
        await expect(mailboxes.ask(SESSION, "task list")).resolves.toEqual([
          "done",
        ]);
        expect(ran).toEqual([{ actor, text: "task list" }]);

        await sessions.ended(SESSION, CLEAN);

        await expect(mailboxes.ask(SESSION, "task list")).resolves.toBeNull();
      },
    );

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

  it("refuses a step in a folder its agent would first ask to trust, and lets a person open a session there", async () => {
    const grok = fakeGrokOf(bed.module);
    fakeShellOf(bed.module).runnables.add("/usr/bin/grok");
    vi.spyOn(
      bed.module.get(ShellEnvironmentService),
      "locate",
    ).mockResolvedValue("/usr/bin/grok");
    grok.untrusted.add("/code/platform");
    await sessions.create(NEW_SESSION, stepOf("grok"));
    await sessions.create({
      ...NEW_SESSION,
      id: OTHER,
      agent: "grok",
      model: "default",
    });

    const step = await sessions.startOf(SESSION);
    const held = await sessions.startOf(OTHER);

    await expect(step.requireIn("/code/platform")).rejects.toThrow(
      "grok --trust",
    );
    await expect(step.requireIn("/code/other")).resolves.toBeUndefined();
    await expect(held.requireIn("/code/platform")).resolves.toBeUndefined();
  });

  it("refuses a step whose end it could not hear, leaving nothing of it open, and still opens a session", async () => {
    const receiver = bed.module.get<FakeHookReceiverAdapter>(
      HOOK_RECEIVER_PORT,
      { strict: false },
    );
    const mailboxes = fakeMailboxOf(bed.module);
    fakeCodexCliOf(bed.module).trust = Promise.resolve("refused");

    await expect(started("codex")).rejects.toMatchObject({
      code: "AGENT.CANNOT_PLAY_STEP",
      reason: expect.stringMatching(/hooks .* Codex .* retry it/u),
    });

    expect(receiver.admitted()).toEqual([]);
    await expect(mailboxes.ask(SESSION, "task list")).resolves.toBeNull();
    await sessions.create({ ...NEW_SESSION, id: OTHER, agent: "codex" });
    await expect(sessions.startOf(OTHER)).resolves.toMatchObject({
      tellsStatus: false,
    });
  });

  it.each([
    { agent: "codex", command: "codex login" },
    { agent: "grok", command: "grok login" },
  ] as const)(
    "refuses a step of $agent signed out, with the command that signs in, and lets a person open a session there",
    async ({ agent, command }) => {
      fakeShellOf(bed.module).runnables.add("/fake/bin/grok");
      fakeCodexCliOf(bed.module).signedIn = false;
      fakeGrokOf(bed.module).signedIn = false;
      await sessions.create(NEW_SESSION, stepOf(agent));
      await sessions.create({
        ...NEW_SESSION,
        id: OTHER,
        agent,
        model: "default",
      });

      const step = await sessions.startOf(SESSION);
      const held = await sessions.startOf(OTHER);

      await expect(step.requireIn("/code/platform")).rejects.toMatchObject({
        code: "AGENT.CANNOT_PLAY_STEP",
        reason: expect.stringMatching(
          new RegExp(`signed out.*${command}.* retry the step`, "u"),
        ),
      });
      await expect(held.requireIn("/code/platform")).resolves.toBeUndefined();
    },
  );

  it("starts a step whose agent does not say whether it is signed in, or has no sign-in of its own", async () => {
    fakeCodexCliOf(bed.module).signedIn = null;
    await sessions.create(NEW_SESSION, stepOf("codex"));
    await sessions.create({ ...NEW_SESSION, id: OTHER }, stepOf("claude"));

    for (const id of [SESSION, OTHER]) {
      const step = await sessions.startOf(id);

      await expect(step.requireIn("/code/platform")).resolves.toBeUndefined();
    }
  });

  it("refuses a step whose mailbox could not open, since it could record no output, and still opens a session", async () => {
    vi.spyOn(fakeMailboxOf(bed.module), "open").mockRejectedValue(
      new Error("the disk is full"),
    );

    await expect(started("codex")).rejects.toMatchObject({
      code: "AGENT.CANNOT_PLAY_STEP",
      reason: expect.stringMatching(/outputs.* retry it/u),
    });
    await sessions.create({ ...NEW_SESSION, id: OTHER, agent: "codex" });
    await expect(sessions.startOf(OTHER)).resolves.toBeDefined();
  });

  it("refuses a step to an agent that lacks what a step needs", async () => {
    const { agents, claude } = agentsOf();
    vi.spyOn(agents, "get").mockReturnValue({
      ...claude,
      sessions: claude.sessions && { ...claude.sessions, commandDoor: null },
    });
    await sessions.create(NEW_SESSION, stepOf("claude"));

    await expect(sessions.startOf(SESSION)).rejects.toMatchObject({
      code: "AGENT.CANNOT_PLAY_STEP",
      reason: expect.stringContaining("another agent"),
    });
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
            last_assistant_message: "Ok.",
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
      await vi.waitFor(() => {
        expect(ended).toHaveLength(1);
      });
      await sessions.ended(SESSION, CLEAN);
    }

    it("learns from its hooks the conversation of a Codex step and the reply that ends it", async () => {
      await firstEnded();

      expect(ended).toEqual([
        expect.objectContaining({
          conversationId: TOLD,
          lastAssistantMessage: "Ok.",
          stepIndex: 1,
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
      "goes on from it with session: $kind, with what the step asks in the prompt, since the conversation keeps its first instruction",
      async ({ kind, command }) => {
        await firstEnded();

        const { args } = await nextStart(kind);

        expect(args[0]).toBe(command);
        expect(args.slice(-3)).toEqual([
          "--",
          TOLD,
          expect.stringMatching(
            new RegExp(`${STEP}[^]*/review the login$`, "u"),
          ),
        ]);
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

      expect(args[0]).toBe("resume");
      expect(args.slice(-3)).toEqual([
        "--",
        TOLD,
        expect.stringMatching(new RegExp(`${STEP}[^]*Go on\\.$`, "u")),
      ]);
    });

    it("continues a step the version before this one had started, with the command it can run and without its closing message", async () => {
      fakeShellOf(bed.module).runnables.add("/fake/bin/grok");
      const written =
        'Return values: record each one with `"$VERDIKT_COMMAND" output <name>=<value>`.';
      await sessions.create(NEW_SESSION, {
        ...stepOf("grok"),
        instruction: written,
      });
      await sessions.start({ sessionId: SESSION }, (start) => {
        told(start, "SessionStart");
        return Promise.resolve(null);
      });
      await sessions.ended(SESSION, CRASH);

      await sessions.continueStep(SESSION, "Go on.");
      const { args } = await sessions.startOf(SESSION);
      const prompt = args.at(-1) ?? "";

      expect(prompt.indexOf(written)).toBeGreaterThan(
        prompt.indexOf("no longer applies"),
      );
      expect(prompt).toContain(
        'run `verdikt` where a text says "$VERDIKT_COMMAND"',
      );
      expect(prompt).toMatch(/Go on\.$/u);
    });

    it("refuses to continue a step of Codex the version before this one had started, and says to retry it", async () => {
      await firstEnded();
      await sessions.continueStep(SESSION, "Go on.");
      const files = fakeCodexOf(bed.module);
      const start = await sessions.startOf(SESSION);

      files.ranOnce = [TOLD];

      await expect(start.requireIn("/code/platform")).rejects.toMatchObject({
        code: "AGENT.CANNOT_PLAY_STEP",
        reason: expect.stringMatching(/^Retry the step.*earlier version/u),
      });
    });

    it("refuses to continue a step whose conversation Codex never told, instead of asking the user to pick one", async () => {
      await started("codex");
      await sessions.ended(SESSION, CRASH);
      await sessions.continueStep(SESSION, "Go on.");

      await expect(sessions.startOf(SESSION)).rejects.toMatchObject({
        code: "AGENT.CANNOT_PLAY_STEP",
        reason: expect.stringContaining("retry the step"),
      });
    });

    it("opens a step that ended again, for the user to go on with it", async () => {
      await firstEnded();
      await sessions.turn(SESSION, "on");

      const { args } = await sessions.startOf(SESSION);

      expect(args[0]).toBe("resume");
      expect(args.slice(-2)).toEqual(["--", TOLD]);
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

  it.each([CLEAN, CRASH])(
    "tells the end of the session of a Codex step that exits with $code, and of no reply",
    async (exit) => {
      await started("codex");

      await sessions.ended(SESSION, exit);

      expect(ended).toEqual([]);
      expect(sessionEnds).toEqual([new SessionEndedEvent(TASK, SESSION, exit)]);
    },
  );
});
