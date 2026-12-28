import { EventBus } from "@nestjs/cqrs";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { AGENT_PLUGIN_PORT } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";
import { FakeAgentPluginAdapter } from "@repo/core/modules/session/adapters/agent-plugin/fake-agent-plugin.adapter";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import type { SessionStart } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import { SessionSkillCalledEvent } from "@repo/core/modules/session/domain/session/session-skill-called.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { fakeCodexCliOf } from "@repo/core/test-utils/codex-testing";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const FILE = `/home/ada/.codex/sessions/2026/12/28/rollout-2026-12-28T10-00-00-${CONVERSATION}.jsonl`;
const CLEAN = { code: 0, signal: null, error: null };

describe("a session of Codex", () => {
  let bed: TaskCreationBed;
  let sessions: SessionService;
  let receiver: FakeHookReceiverAdapter;
  let store: InMemoryConversationStoreAdapter;

  async function open(
    executable: string | null,
    prompt = "Fix the login",
  ): Promise<void> {
    receiver = new FakeHookReceiverAdapter();
    store = new InMemoryConversationStoreAdapter();
    const shell = new FakeShellEnvironmentAdapter();
    shell.launchEnv = { PATH: "/usr/bin", HOME: "/home/ada" };
    shell.runnables.add("/usr/bin/codex");
    bed = await bootTaskCreation({
      overrides: [
        { provide: CONVERSATION_STORE_PORT, useValue: store },
        { provide: HOOK_RECEIVER_PORT, useValue: receiver },
        { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
        {
          provide: AGENT_PLUGIN_PORT,
          useValue: new FakeAgentPluginAdapter({
            folder: "/plugin",
            executable,
            client: null,
          }),
        },
      ],
    });
    sessions = bed.module.get(SessionService);
    await sessions.create({
      id: SESSION,
      taskId: TASK,
      prompt,
      agent: "codex",
      model: "default",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
  }

  beforeEach(() => open("/app/verdikt"));

  afterEach(async () => {
    await bed.module.close();
  });

  function started(): Promise<SessionStart> {
    return sessions.start({ sessionId: SESSION }, (start) =>
      Promise.resolve(start),
    );
  }

  function startedIn(folder: string | null): Promise<SessionStart> {
    return sessions.start(
      { sessionId: SESSION, folderOf: () => Promise.resolve(folder) },
      (start) => Promise.resolve(start),
    );
  }

  async function startedAgain(): Promise<SessionStart> {
    await sessions.ended(SESSION, CLEAN);
    await sessions.turn(SESSION, "on");
    return started();
  }

  async function heard() {
    const stream = sessions.watchStatuses({});
    const first = await stream.next();
    await stream.return(undefined);
    return first.done === true ? [] : first.value.changes;
  }

  it("follows its status and the conversation Codex named, then resumes that one", async () => {
    store.write(FILE, "{}\n");
    const { env } = await started();
    const token = env.VERDIKT_HOOK_TOKEN ?? "";
    const body = { session_id: CONVERSATION, transcript_path: FILE };

    receiver.deliver({ token, event: "SessionStart", body });
    receiver.deliver({ token, event: "UserPromptSubmit", body });

    await vi.waitFor(async () => {
      await expect(heard()).resolves.toEqual([
        {
          sessionId: SESSION,
          status: "working",
          markedUnread: false,
          silent: false,
        },
      ]);
    });
    receiver.deliver({ token, event: "Interrupt", body });
    await vi.waitFor(async () => {
      await expect(heard()).resolves.toMatchObject([{ status: "idle" }]);
    });
    const { args } = await startedAgain();
    expect(args[0]).toBe("resume");
    expect(args.slice(-2)).toEqual(["--", CONVERSATION]);
  });

  it("lets the user pick the conversation when Codex never said which one it opened", async () => {
    await started();

    const { args } = await startedAgain();

    expect(args[0]).toBe("resume");
    expect(args).not.toContain("--");
  });

  it("says it will tell nothing when Codex could not take the hooks", async () => {
    await bed.module.close();
    await open(null);

    await started();

    await expect(heard()).resolves.toEqual([
      { sessionId: SESSION, status: "idle", markedUnread: false, silent: true },
    ]);
    await expect(sessions.busyIn(TASK)).resolves.toMatchObject({ id: SESSION });
  });

  it("keeps Codex out of a locked task folder with no approval that could open it", async () => {
    const { args } = await sessions.startOf(SESSION, {
      lockOf: () => Promise.resolve({ kind: "folder", folder: "/work/task" }),
    });

    expect(args.join(" ")).toContain('"/work/task"="read"');
    expect(args.join(" ")).toContain("sandbox_approval=false");
  });

  it("refuses a locked task folder with an agent that cannot be kept out of it", async () => {
    const agents = bed.module.get(AgentProviderService);
    const codex = agents.get("codex");
    vi.spyOn(agents, "get").mockReturnValue({
      ...codex,
      sessions: codex.sessions && { ...codex.sessions, locksFolder: false },
    });

    await expect(
      sessions.startOf(SESSION, {
        lockOf: () => Promise.resolve({ kind: "folder", folder: "/work/task" }),
      }),
    ).rejects.toMatchObject({ code: "AGENT.CANNOT_LOCK" });
  });

  describe("its skills", () => {
    const FOLDER = "/worktrees/fix-login";

    async function openWith(prompt: string): Promise<void> {
      await bed.module.close();
      await open("/app/verdikt", prompt);
      fakeCodexCliOf(bed.module).skills = [
        {
          name: "review",
          description: null,
          scope: "repo",
          file: `${FOLDER}/.agents/skills/review/SKILL.md`,
        },
      ];
    }

    it.each([
      { prompt: "/review the login", given: "$review the login" },
      { prompt: "/review", given: "$review" },
      { prompt: "$review the login", given: "$review the login" },
      { prompt: "/unknown the login", given: "/unknown the login" },
      { prompt: "Then /review it", given: "Then /review it" },
    ])("gives Codex $given for $prompt", async ({ prompt, given }) => {
      await openWith(prompt);

      const { args } = await startedIn(FOLDER);

      expect(args.at(-1)).toBe(given);
    });

    it("leaves the prompt as it is when the folder or the list is unknown", async () => {
      await openWith("/review the login");
      expect((await startedIn(null)).args.at(-1)).toBe("/review the login");

      await openWith("/review the login");
      fakeCodexCliOf(bed.module).skills = null;
      expect((await startedIn(FOLDER)).args.at(-1)).toBe("/review the login");
    });

    it("tells the skills a prompt typed later calls, with the level Codex gives", async () => {
      await openWith("Fix the login");
      const called: SessionSkillCalledEvent["props"][] = [];
      bed.module.get(EventBus).subscribe((event) => {
        if (event instanceof SessionSkillCalledEvent) {
          called.push(event.props);
        }
      });
      const { env } = await startedIn(FOLDER);

      receiver.deliver({
        token: env.VERDIKT_HOOK_TOKEN ?? "",
        event: "UserPromptSubmit",
        body: {
          session_id: CONVERSATION,
          prompt: "$review it for $5 or $HOME",
        },
      });

      await vi.waitFor(() => {
        expect(called).toEqual([
          expect.objectContaining({
            sessionId: SESSION,
            conversationId: CONVERSATION,
            skill: "review",
            level: "project",
            caller: "person",
            stepIndex: null,
          }),
        ]);
      });
    });
  });
});
