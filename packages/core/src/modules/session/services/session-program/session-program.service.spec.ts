import { EventBus } from "@nestjs/cqrs";
import type { SessionStart } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import { SessionStepStartedEvent } from "@repo/core/modules/session/domain/session/session-step-started.event";
import type { StepStart } from "@repo/core/modules/session/domain/session/session.types";
import { SessionAgentService } from "@repo/core/modules/session/services/session-agent/session-agent.service";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionPluginsService } from "@repo/core/modules/session/services/session-plugins/session-plugins.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { CLAUDE_CONVERSATION } from "@repo/core/test-utils/agent-testing";
import {
  bootSessionAccounts,
  type SessionAccountBed,
} from "@repo/core/test-utils/session-account-testing";
import {
  takesCommands,
  WITH_COMMAND,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const NEXT = "0190a3c2-7b1e-7c00-9000-000000000002";
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const FILE = `-work-repo/${CONVERSATION}.jsonl`;
const LINE = '{"type":"user"}\n';
const CODEX_STEP: StepStart = {
  seq: 0,
  title: null,
  prompt: "/review",
  agent: "codex",
  model: "gpt-5.5",
  effort: "high",
  instruction: null,
  conversation: { kind: "new" },
  environment: {},
};
const CLEAN = { code: 0, signal: null, error: null };

describe("SessionProgramService", () => {
  let bed: SessionAccountBed;
  let sessions: SessionService;
  let started: SessionStart[] = [];

  beforeEach(async () => {
    started = [];
    bed = await bootSessionAccounts({ env: WITH_COMMAND });
    takesCommands(bed.module);
    sessions = bed.module.get(SessionService);
    await create(SESSION, null);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function create(id: string, step: StepStart | null): Promise<void> {
    await sessions.create(
      {
        id,
        taskId: TASK,
        prompt: "Fix the login",
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      },
      step,
    );
  }

  function start(
    sessionId = SESSION,
    signal = new AbortController().signal,
  ): Promise<string> {
    return sessions.start({ sessionId, signal }, (given) => {
      started.push(given);
      return Promise.resolve("started");
    });
  }

  async function stopThenTurnOn(): Promise<void> {
    await sessions.ended(SESSION, CLEAN);
    await sessions.turn(SESSION, "on");
  }

  async function waits(reason: string): Promise<void> {
    await vi.waitFor(async () => {
      const { overview } = await bed.accounts.overview({ readsSignIns: false });
      expect(overview.sessions).toContainEqual(
        expect.objectContaining({ sessionId: SESSION, waiting: reason }),
      );
    });
  }

  async function said(
    accountFolder: string,
    { line = LINE, sessionId = SESSION } = {},
  ): Promise<string> {
    const file = `${accountFolder}/${FILE}`;
    bed.store.write(file, line);
    const writer = bed.module.get(SessionWriteService);
    await writer.run(sessionId, async (queued) => {
      await writer.write(queued, (found, at) =>
        found.converse(CONVERSATION, at),
      );
      await bed.module.get(SessionConversationService).located(queued, {
        taskId: TASK,
        place: { conversationId: CONVERSATION, file },
        conversation: CLAUDE_CONVERSATION,
      });
    });
    return file;
  }

  it("starts as before, with nothing added to its environment, when the terminal's account is the only one", async () => {
    await expect(start()).resolves.toBe("started");

    expect(started[0]?.env).not.toHaveProperty("FAKE_ACCOUNT_FOLDER");
    expect(bed.provider.reads).toEqual([]);
  });

  it("starts on the account of the space of its task", async () => {
    const work = await bed.addAccount("alex@example.com");
    await bed.personalUses(work);

    await start();

    expect(started[0]?.env.FAKE_ACCOUNT_FOLDER).toBe(`/accounts/${work}`);
  });

  it("starts once, on the new account, when its space changes just before its program", async () => {
    const work = await bed.addAccount("alex@example.com");
    const agents = bed.module.get(SessionAgentService);
    const startOf = agents.startOf.bind(agents);
    vi.spyOn(agents, "startOf").mockImplementationOnce(async (...given) => {
      const prepared = await startOf(...given);
      await bed.accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId: work,
        running: "restart",
      });
      return prepared;
    });

    await expect(start()).resolves.toBe("started");

    expect(started).toHaveLength(1);
    expect(started[0]?.env.FAKE_ACCOUNT_FOLDER).toBe(`/accounts/${work}`);
  });

  it("waits while its account is signed out, never on another one, and starts by itself once signed in", async () => {
    const work = await bed.addAccount("alex@example.com");
    await bed.personalUses(work);
    bed.provider.signedOutNow(work);
    await bed.accounts.overview({ readsSignIns: false });

    const starting = start();
    await waits("signed-out");
    expect(started).toEqual([]);
    bed.provider.signedInAs(work, "alex@example.com");
    await bed.accounts.overview({ readsSignIns: false });

    await expect(starting).resolves.toBe("started");
    expect(started[0]?.env.FAKE_ACCOUNT_FOLDER).toBe(`/accounts/${work}`);
  });

  it("lets go of the wait of a session turned off, and of a start given up", async () => {
    const work = await bed.addAccount("alex@example.com");
    await bed.personalUses(work);
    bed.provider.signedOutNow(work);
    await bed.accounts.overview({ readsSignIns: false });
    const givenUp = new Error("given up");
    const page = new AbortController();
    const abandoned = start(SESSION, page.signal).catch(
      (error: unknown) => error,
    );
    await waits("signed-out");
    page.abort(givenUp);
    await expect(abandoned).resolves.toBe(givenUp);

    const refused = start().catch((error: unknown) => error);
    await waits("signed-out");
    await sessions.turn(SESSION, "off");

    await expect(refused).resolves.toMatchObject({ code: "SESSION.OFF" });
    expect(started).toEqual([]);
  });

  it("resumes its conversation on the new account of its space, and comes back with what was said there", async () => {
    const work = await bed.addAccount("alex@example.com");
    await start();
    const before = await said("/own/projects");
    await stopThenTurnOn();
    await bed.personalUses(work);

    await start();

    const carried = `/conversations/${work}/${FILE}`;
    expect(bed.store.read(carried)).toBe(LINE);
    expect(bed.store.read(before)).toBe(LINE);
    expect(started[1]?.args).toContain(CONVERSATION);

    await said(`/accounts/${work}/projects`, { line: LINE + LINE });
    bed.store.write(carried, LINE + LINE);
    await stopThenTurnOn();
    await bed.personalUses("own");
    await start();

    expect(bed.store.read(before)).toBe(LINE + LINE);
  });

  it("leaves the conversation where it is when the account did not change", async () => {
    await bed.addAccount("alex@example.com");
    await start();
    const file = await said("/own/projects");
    await stopThenTurnOn();
    const carry = vi.spyOn(bed.store, "carry");

    await start();

    expect(carry).not.toHaveBeenCalled();
    expect(bed.store.read(file)).toBe(LINE);
  });

  it("resumes from the fullest copy, when another session took the conversation further on another account", async () => {
    const work = await bed.addAccount("alex@example.com");
    await start();
    const before = await said("/own/projects");
    await sessions.ended(SESSION, CLEAN);
    await create(NEXT, {
      ...CODEX_STEP,
      agent: "claude",
      model: "opus",
      conversation: { kind: "reuse", sessionId: SESSION },
    });
    await bed.personalUses(work);
    await start(NEXT);
    const further = `/conversations/${work}/${FILE}`;
    bed.store.write(further, LINE + LINE);
    bed.clock.advance(1000);
    await said(`/accounts/${work}/projects`, {
      line: LINE + LINE,
      sessionId: NEXT,
    });
    bed.store.write(further, LINE + LINE);
    await sessions.ended(NEXT, CLEAN);
    await bed.personalUses("own");
    await sessions.turn(SESSION, "on");

    await start();

    expect(bed.store.read(before)).toBe(LINE + LINE);
  });

  it.each([
    { agent: "codex", model: "gpt-5.5" },
    { agent: "grok", model: "grok-4.7" },
  ])(
    "starts a $agent step on the $agent account of its space, whatever the state of the others",
    async ({ agent, model }) => {
      vi.spyOn(
        bed.module.get(ShellEnvironmentService),
        "locate",
      ).mockImplementation((command) => Promise.resolve(`/bin/${command}`));
      const claude = await bed.addAccount("alex@example.com");
      await bed.personalUses(claude);
      bed.provider.signedOutNow(claude);
      const work = await bed.addAccount("work@example.com", agent);
      await bed.personalUses(work);
      await create(NEXT, {
        ...CODEX_STEP,
        agent,
        model,
        prompt: "Review it",
      });

      await expect(start(NEXT)).resolves.toBe("started");

      expect(started[0]?.env.FAKE_ACCOUNT_FOLDER).toBe(`/accounts/${work}`);
    },
  );

  it.each([
    { agent: "claude", model: "opus" },
    { agent: "codex", model: "gpt-5.5" },
    { agent: "grok", model: "grok-4.7" },
  ])(
    "leads the PATH of a $agent step with the folder of the verdikt command",
    async ({ agent, model }) => {
      vi.spyOn(
        bed.module.get(ShellEnvironmentService),
        "locate",
      ).mockImplementation((command) => Promise.resolve(`/bin/${command}`));
      const path = await bed.module.get(SessionPluginsService).commandPath();
      await create(NEXT, { ...CODEX_STEP, agent, model, prompt: "Review it" });

      await start(NEXT);

      expect(started[0]?.env.PATH?.split(":")[0]).toBe(path?.folder);
    },
  );

  it("tells that a step started, once its program runs, and never again for its session", async () => {
    const told: SessionStepStartedEvent["props"][] = [];
    bed.module.get(EventBus).subscribe((event) => {
      if (event instanceof SessionStepStartedEvent) {
        told.push(event.props);
      }
    });
    await create(NEXT, { ...CODEX_STEP, agent: "claude", model: "opus" });

    await expect(
      sessions.start({ sessionId: NEXT }, () =>
        Promise.reject(new Error("no terminal")),
      ),
    ).rejects.toThrow("no terminal");
    expect(told).toEqual([]);

    await start(NEXT);
    await sessions.ended(NEXT, CLEAN);
    await sessions.turn(NEXT, "on");
    await start(NEXT);
    await start(SESSION);

    expect(told).toEqual([
      expect.objectContaining({
        taskId: TASK,
        sessionId: NEXT,
        stepIndex: 0,
        model: "opus",
        effort: "high",
      }),
    ]);
  });
});
