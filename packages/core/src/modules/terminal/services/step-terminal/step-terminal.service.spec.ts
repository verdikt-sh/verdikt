import { MessageChannel } from "node:worker_threads";

import { AgentCannotPlayStepException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import { FlowScriptsNotTrustedException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { McpServerService } from "@repo/core/modules/mcp-server/mcp-server.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { PtyService } from "@repo/core/modules/pty/pty.service";
import { ScriptWorktreeNotReadyException } from "@repo/core/modules/script/domain/script-run/script-run.exceptions";
import { ScriptService } from "@repo/core/modules/script/script.service";
import {
  SessionAlreadyRunningException,
  SessionSkillFileMissingException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskOffException } from "@repo/core/modules/task/domain/task/task.exceptions";
import { OpenTerminalsService } from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";
import {
  createFlowTask,
  FLOW_BED_ROOT,
} from "@repo/core/test-utils/flow-testing";
import { fakeMcpOf } from "@repo/core/test-utils/mcp-testing";
import {
  fakeScriptsOf,
  SCRIPT_TEST_WORKTREES,
} from "@repo/core/test-utils/script-testing";
import {
  bootStepTerminals,
  modelNotListed,
  type StepTerminalBed,
} from "@repo/core/test-utils/step-terminal-testing";
import {
  FAKE_CLAUDE,
  firstSessionOf,
} from "@repo/core/test-utils/task-creation-testing";
import {
  framesOf,
  pause,
  TERMINAL_SIZE as SIZE,
} from "@repo/core/test-utils/terminal-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const GRACE_MS = 60;
const IDLE_MS = 100;
const LIMIT = 64;
const LAUNCH_PID = 5000;
const LAUNCH = "#!/bin/sh\nexit 0\n";
const PROMPT = "/pair add a button";
const FLOW = `steps:
  - skill: research
  - skill: implement
    session: reuse
`;
const GATED = `steps:
  - skill: research
  - skill: implement
    confirm: true
`;
const TOOLED = `steps:
  - skill: research
    mcp: [linear]
`;
const COMPARED = `steps:
  - skill: research
    foreach: |
      careful
      terse
  - choose: \${{ steps.research.outputs }}
    id: pick
    ask: Which one goes on?
`;
const SERVERS = `servers:
  linear:
    command: linear-mcp
`;
const FAILED = "The session of this step could not start";
const TURNED_OFF = "Its session was turned off before the step ended.";
const STILL_OPEN =
  "Another session of this conversation is still open. Turn it off, then retry.";

describe("StepTerminalService", () => {
  let bed: StepTerminalBed;
  let sessions: SessionService;
  let offered = 0;

  beforeEach(async () => {
    bed = await bootStepTerminals({
      graceMs: GRACE_MS,
      idleMs: IDLE_MS,
    });
    sessions = bed.module.get(SessionService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "pair", text: FLOW },
      { name: "gated", text: GATED },
      { name: "tooled", text: TOOLED },
      { name: "compared", text: COMPARED },
    ]);
    await fakeMcpOf(bed.module).disk.write(
      { root: FLOW_BED_ROOT, path: ".verdikt/mcp.yaml" },
      SERVERS,
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  async function createTask(prompt = PROMPT): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID),
    });
  }

  it("writes what the agent says of the folder above what the step prints, then runs its command", async () => {
    const start = sessions.start.bind(sessions);
    vi.spyOn(sessions, "start").mockImplementation((asked, spawn) =>
      start(asked, (given) =>
        spawn({
          ...given,
          noticeIn: () => Promise.resolve("This folder's not read."),
        }),
      ),
    );
    await createTask();

    const { command, args } = (await bed.claudeAt(0)).input;

    expect(command).toBe("/bin/sh");
    expect(args.slice(0, 4)).toEqual([
      "-c",
      `printf '%s\\n\\n' "$0"; exec "$@"`,
      "This folder's not read.",
      FAKE_CLAUDE.path,
    ]);
  });

  it("fails the step before its program starts, with the reason its agent gives for that folder", async () => {
    const start = sessions.start.bind(sessions);
    vi.spyOn(sessions, "start").mockImplementation((asked, spawn) =>
      start(asked, (given) =>
        spawn({
          ...given,
          requireIn: () =>
            Promise.reject(
              new AgentCannotPlayStepException("Trust this folder first."),
            ),
        }),
      ),
    );
    await createTask();

    await vi.waitFor(async () => {
      await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBe(
        "Trust this folder first.",
      );
    });
    expect(bed.ptys.spawned).toEqual([]);
  });

  async function live(index: number) {
    const claude = await bed.claudeAt(index);
    await vi.waitFor(async () => {
      const waits = await sessions.firstStartOf(SESSION_ID);
      expect(waits).toBe("none");
    });
    return claude;
  }

  function offer(): { terminalId: string; page: MessageChannel["port1"] } {
    offered += 1;
    const terminalId = `terminal-${String(offered)}`;
    const { port1, port2 } = new MessageChannel();
    bed.terminals.offerTerminalPort(terminalId, port2);
    return { terminalId, page: port1 };
  }

  function open(terminalId: string, sessionId = SESSION_ID): Promise<void> {
    return bed.terminals.open({
      terminalId,
      program: "agent",
      sessionId,
      taskId: null,
      cwd: null,
      ...SIZE,
      cols: 132,
    });
  }

  async function stateOf(sessionId = SESSION_ID): Promise<string | null> {
    const held = (await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? [];
    return held.find(({ id }) => id === sessionId)?.state ?? null;
  }

  it("starts the first step of a new task with no page, and keeps it past the grace period", async () => {
    await createTask();

    const claude = await bed.claudeAt(0);
    expect(claude.input.args.at(-1)).toBe(
      "/verdikt-flow:research add a button",
    );
    expect(claude.size).toEqual(SIZE);
    await pause(GRACE_MS * 2);
    expect(claude.disposed).toBe(false);
    expect(bed.ptys.spawned).toHaveLength(1);
  });

  it("starts nothing for a session that plays no flow", async () => {
    await createTask("add a button");
    await pause(GRACE_MS);

    expect(bed.ptys.spawned).toEqual([]);
  });

  async function createTaskAskingToLaunch(
    prompt = PROMPT,
  ): Promise<() => Promise<void>> {
    const { scripts, processes } = fakeScriptsOf(bed.module);
    scripts.write(
      `${SCRIPT_TEST_WORKTREES}/add-a-button/.verdikt/launch.sh`,
      LAUNCH,
    );
    await createTask(prompt);
    const fingerprint = await bed.launchIs(TASK_ID, "waiting");
    return async () => {
      await vi.waitFor(async () => {
        if (processes.spawned.length === 0) {
          await bed.module
            .get(ScriptService)
            .approve({ taskId: TASK_ID, script: "launch", fingerprint });
        }
        expect(processes.spawned).toHaveLength(1);
      });
      processes.exit(LAUNCH_PID, { code: 0, signal: null, error: null });
      await bed.launchIs(TASK_ID, "passed");
    };
  }

  it("waits for the launch of a new task before it starts the first step", async () => {
    const pass = await createTaskAskingToLaunch();
    await pause(GRACE_MS);
    expect(bed.ptys.spawned).toEqual([]);

    await pass();

    await bed.claudeAt(0);
  });

  it("starts no step while Verdikt quits, and leaves it to wait for its start", async () => {
    vi.spyOn(sessions, "isQuitting").mockReturnValue(true);

    await createTask();
    await pause(GRACE_MS);

    expect(bed.ptys.spawned).toEqual([]);
    await expect(sessions.firstStartOf(SESSION_ID)).resolves.toBe("awaited");
    await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBeNull();
  });

  it("starts no step whose launch passes while Verdikt quits", async () => {
    const pass = await createTaskAskingToLaunch();
    vi.spyOn(sessions, "isQuitting").mockReturnValue(true);

    await pass();
    await pause(GRACE_MS);

    expect(bed.ptys.spawned).toEqual([]);
    await expect(sessions.firstStartOf(SESSION_ID)).resolves.toBe("awaited");
  });

  it("starts the next step with no page, and turns the one before off", async () => {
    await createTask();
    const first = await live(0);

    await bed.flows.next({ sessionId: SESSION_ID, fromStep: 0 });

    const second = await bed.claudeAt(1);
    expect(second.input.args.at(-1)).toBe(
      "/verdikt-flow:implement add a button",
    );
    expect(first.pid).not.toBe(second.pid);
    await expect(stateOf()).resolves.toBe("off");
    await expect(bed.failureOf(SESSION_ID, 1)).resolves.toBeNull();
  });

  it("gives the running terminal to the page that opens the session, at the size of that page", async () => {
    await createTask();
    const claude = await live(0);
    claude.emit("reading the code");
    const { terminalId, page } = offer();
    const frames = framesOf(page);

    await open(terminalId);

    await vi.waitFor(() => {
      expect(frames[0]).toEqual({
        snapshot: expect.stringContaining("reading the code"),
      });
    });
    expect(bed.ptys.spawned).toHaveLength(1);
    expect(claude.size).toEqual({ ...SIZE, cols: 132 });
  });

  it("gives one claude to a page that opens the session while the host starts it", async () => {
    const gate = Promise.withResolvers<void>();
    const spawn = bed.runtime.spawn.bind(bed.runtime);
    const spawning = vi
      .spyOn(bed.runtime, "spawn")
      .mockImplementationOnce(async (input) => {
        await gate.promise;
        return spawn(input);
      });
    await createTask();
    await vi.waitFor(() => {
      expect(spawning).toHaveBeenCalled();
    });
    const { terminalId, page } = offer();
    const frames = framesOf(page);
    const opening = open(terminalId);

    gate.resolve();
    await opening;

    (await bed.claudeAt(0)).emit("hello");
    await vi.waitFor(() => {
      expect(JSON.stringify(frames)).toContain("hello");
    });
    expect(bed.ptys.spawned).toHaveLength(1);
  });

  it("keeps the claude of a running step when its page goes, and gives it to the next page", async () => {
    await createTask();
    const claude = await live(0);
    const first = offer();
    await open(first.terminalId);

    bed.terminals.pageGone();
    first.page.close();
    await pause(GRACE_MS * 3);

    expect(claude.disposed).toBe(false);
    await expect(stateOf()).resolves.toBe("on");
    await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBeNull();
    const again = offer();
    await open(again.terminalId);
    expect(bed.ptys.spawned).toHaveLength(1);
  });

  it("keeps the claude of a running step past the grace period when only its port closed", async () => {
    await createTask();
    const claude = await live(0);
    const { terminalId, page } = offer();
    await open(terminalId);

    page.close();
    await pause(GRACE_MS * 3);

    expect(claude.disposed).toBe(false);
  });

  it("gives the claude no page shows its grace period once its step is over", async () => {
    await createTask();
    await live(0);
    await bed.flows.next({ sessionId: SESSION_ID, fromStep: 0 });
    const second = await bed.claudeAt(1);
    const nextId = (await bed.nextSessionOf(SESSION_ID)) ?? "";
    await pause(GRACE_MS * 2);
    expect(second.disposed).toBe(false);

    await bed.flows.next({ sessionId: nextId, fromStep: 1 }).catch(() => null);
    await bed.flows.replyEnded({
      sessionId: nextId,
      stepIndex: 1,
      lastAssistantMessage: "Done.\n\n<verdikt-step-done/>",
    });

    await vi.waitFor(() => {
      expect(second.disposed).toBe(true);
    });
  });

  it("closes the claude of a session that plays no step when its page goes", async () => {
    await createTask("add a button");
    await bed.launchIs(TASK_ID, "absent");
    await open(offer().terminalId);
    const claude = await bed.claudeAt(0);

    bed.terminals.pageGone();

    await vi.waitFor(() => {
      expect(claude.disposed).toBe(true);
    });
  });

  it("fails the step whose claude cannot start, with its reason", async () => {
    bed.ptys.spawnFailure = "posix_spawnp failed";

    await createTask();

    await vi.waitFor(async () => {
      await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBe(`${FAILED}.`);
    });
  });

  it("runs the flow while a variant found interrupted, whose claude then cannot start, is set aside", async () => {
    const pass = await createTaskAskingToLaunch("/compared add a button");
    const setAside = vi.spyOn(bed.flows, "variantSetAside").mockResolvedValue();
    const runId = await vi.waitFor(async () => {
      const run = await bed.runOf(TASK_ID);
      const sessionId = run?.stepAt(1)?.sessionId ?? "";
      expect(await sessions.firstStartOf(sessionId)).toBe("awaited");
      return run?.id ?? "";
    });
    await bed.recovered(runId);
    expect((await bed.runOf(TASK_ID))?.status).toBe("interrupted");
    bed.spawnFails("posix_spawnp failed");

    await pass();

    await vi.waitFor(() => {
      expect(setAside).toHaveBeenCalledOnce();
    });
    const run = await bed.runOf(TASK_ID);
    expect(run?.stepAt(1)?.failure).toBe(`${FAILED}.`);
    expect(run?.stepAt(0)?.status).toBe("running");
    expect(run?.status).toBe("running");
  });

  it("fails the step whose MCP server cannot start with the reason of the server", async () => {
    const reason =
      "The MCP server linear did not start: Verdikt could not find LINEAR_TOKEN.";
    vi.spyOn(
      bed.module.get(McpServerService, { strict: false }),
      "grant",
    ).mockResolvedValue({ kind: "failed", reason, err: null });

    const tooled = {
      repoId: bed.repoId,
      startRef: null,
      taskId: null,
      inputs: null,
      from: "base",
      prompt: "/tooled add a button",
      choices: {
        model: "opus",
        effort: "high",
        permissionMode: "accept-edits",
        fastMode: false,
      },
    } as const;
    const { questions } = await bed.flows.prepare(tooled);
    await bed.flows.trust({ ...tooled, questions });

    await createTask(tooled.prompt);

    await vi.waitFor(async () => {
      await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBe(reason);
    });
    expect(bed.ptys.spawned).toEqual([]);
  });

  it("keeps waiting the step whose MCP server is not approved, and starts it in the page once it is", async () => {
    vi.spyOn(sessions, "start").mockRejectedValueOnce(
      new FlowScriptsNotTrustedException("the server changed"),
    );

    await createTask();

    await vi.waitFor(() => {
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          level: "warn",
          message: "a flow step waits for its MCP server to be approved",
        }),
      );
    });
    await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBeNull();
    await expect(sessions.firstStartOf(SESSION_ID)).resolves.toBe("awaited");
    expect(bed.ptys.spawned).toEqual([]);

    await open(offer().terminalId);

    await live(0);
    expect(bed.ptys.spawned).toHaveLength(1);
  });

  it("fails the step when too many terminals are open", async () => {
    for (let index = 0; index < LIMIT; index += 1) {
      const { terminalId } = offer();
      await bed.terminals.open({
        terminalId,
        program: "agent",
        sessionId: null,
        taskId: null,
        cwd: "/work",
        ...SIZE,
      });
    }

    await createTask();

    await vi.waitFor(async () => {
      await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBe(
        `${FAILED}: too many terminals are open.`,
      );
    });
  });

  it("fails the step whose worktree cannot be made", async () => {
    vi.spyOn(bed.git, "addWorktree").mockResolvedValue("unknown");

    await createTask();

    await vi.waitFor(async () => {
      await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBe(
        `${FAILED}: the worktree of its task could not be made.`,
      );
    });
    expect(bed.ptys.spawned).toEqual([]);
  });

  function failure(seq = 0): Promise<string> {
    return vi.waitFor(async () => {
      const reason = await bed.failureOf(SESSION_ID, seq);
      if (reason === null) {
        throw new Error("the step has not failed");
      }
      return reason;
    });
  }

  async function runIdOf(): Promise<string> {
    return (await bed.flows.stepPlayedBy(SESSION_ID))?.runId ?? "";
  }

  it.each([
    [modelNotListed(), `${FAILED}: Claude Code no longer offers its model.`],
    [
      new SessionSkillFileMissingException("no file"),
      `${FAILED}: its skill has no SKILL.md to read.`,
    ],
    [
      new ScriptWorktreeNotReadyException("gone"),
      `${FAILED}: its worktree is gone.`,
    ],
  ])("fails the step with the reason of %s", async (error, reason) => {
    vi.spyOn(sessions, "start").mockRejectedValueOnce(error);

    await createTask();

    await expect(failure()).resolves.toBe(reason);
  });

  it("fails at once the step whose session is turned off before its first start", async () => {
    const pass = await createTaskAskingToLaunch();

    await sessions.turn(SESSION_ID, "off");
    await expect(failure()).resolves.toBe(TURNED_OFF);

    await pass();
    await pause(GRACE_MS * 2);
    expect(bed.ptys.spawned).toEqual([]);
  });

  it("fails at once the step whose session is archived before its first start", async () => {
    await createTaskAskingToLaunch();

    await sessions.archive(SESSION_ID);

    await expect(failure()).resolves.toBe(TURNED_OFF);
    expect(bed.ptys.spawned).toEqual([]);
  });

  it.each([
    { answer: "approve", prompt: "/gated add a button", seq: 1 },
    { answer: "restart", prompt: "/gated add a button", seq: 0 },
    { answer: "skip", prompt: PROMPT, seq: 0 },
  ] as const)(
    "turns the task on for the step a click on $answer starts, and runs it",
    async ({ answer, prompt, seq }) => {
      await createTask(prompt);
      await live(0);
      const runId = await runIdOf();
      if (answer === "skip") {
        await bed.flows.stepFailed({ runId, seq, reason: "no", err: null });
      } else {
        await bed.flows.next({ sessionId: SESSION_ID, fromStep: 0 });
      }
      await bed.turnTask(TASK_ID, "off");

      await bed.answerStep(answer, { runId, seq });

      await bed.claudeAt(1);
      expect(bed.ptys.spawned).toHaveLength(2);
    },
  );

  it("logs the run of a step that waits for the claude of its conversation", async () => {
    await createTask();
    await live(0);
    const runId = await runIdOf();
    await open(offer().terminalId);
    vi.spyOn(bed.module.get(ProcessService), "reapOwner").mockResolvedValue([]);

    await bed.flows.next({ sessionId: SESSION_ID, fromStep: 0 });

    await vi.waitFor(() => {
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          message: "a session waits for the agent of its conversation",
          fields: expect.objectContaining({
            runId,
            runningSessionId: SESSION_ID,
          }),
        }),
      );
    });
  });

  it.each([
    ["opened", "add a button"],
    ["took over", PROMPT],
  ])(
    "starts no grace period for a terminal a page %s and that did not start",
    async (_way, prompt) => {
      const refused = Promise.withResolvers<never>();
      const starting = vi
        .spyOn(sessions, "start")
        .mockImplementation(() => refused.promise);
      await createTask(prompt);
      const hosted = prompt === PROMPT ? 1 : 0;
      await vi.waitFor(() => {
        expect(starting).toHaveBeenCalledTimes(hosted);
      });
      const opening = open(offer().terminalId);
      opening.catch(() => null);

      refused.reject(new Error("no claude"));

      await expect(opening).rejects.toThrow("no claude");
      await pause(GRACE_MS * 3);
      expect(bed.logger.messages("info")).not.toContain(
        "detached terminal reaped after its grace period",
      );
    },
  );

  it("interrupts the step of a task turned off before its first start, and starts it on a retry", async () => {
    const pass = await createTaskAskingToLaunch();
    const runId = await runIdOf();

    await bed.turnTask(TASK_ID, "off");
    await vi.waitFor(async () => {
      const step = await bed.flows.runStep({ runId, seq: 0 });
      expect(step?.run.status).toBe("interrupted");
    });
    expect(bed.ptys.spawned).toEqual([]);

    await bed.flows.rerunStep({ runId, seq: 0 });
    await pass();
    await bed.claudeAt(0);
  });

  it("fails the step that starts while its task is off", async () => {
    vi.spyOn(sessions, "start").mockRejectedValueOnce(
      new TaskOffException("the task is off"),
    );

    await createTask();

    await expect(failure()).resolves.toBe(TURNED_OFF);
  });

  it("fails the step once another claude of its conversation stays open, and starts it on a retry", async () => {
    await createTask();
    await live(0);
    const runId = await runIdOf();
    await open(offer().terminalId);
    const processes = bed.module.get(ProcessService);
    const reap = vi.spyOn(processes, "reapOwner").mockResolvedValue([]);

    await bed.flows.next({ sessionId: SESSION_ID, fromStep: 0 });

    await expect(failure(1)).resolves.toBe(STILL_OPEN);
    expect(bed.ptys.spawned).toHaveLength(1);
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "error",
        fields: expect.objectContaining({
          runId,
          seq: 1,
          reason: STILL_OPEN,
        }),
      }),
    );

    reap.mockRestore();
    await sessions.turn(SESSION_ID, "off");
    await bed.flows.rerunStep({ runId, seq: 1 });
    await bed.claudeAt(1);
  });

  it.each(["the host", "a page"])(
    "gives the claude %s starts to the page opened after a reload",
    async (starter) => {
      const gate = Promise.withResolvers<void>();
      const start = sessions.start.bind(sessions);
      const starting = vi
        .spyOn(sessions, "start")
        .mockImplementationOnce((input, spawn) =>
          start(input, async (given) => {
            await gate.promise;
            return spawn(given);
          }),
        );
      const pass =
        starter === "a page" ? await createTaskAskingToLaunch() : createTask;
      const first = offer();
      const left =
        starter === "a page"
          ? [open(first.terminalId).catch((error: unknown) => error)]
          : [];
      await pass();
      await vi.waitFor(() => {
        expect(starting).toHaveBeenCalled();
      });
      if (starter === "the host") {
        left.push(open(first.terminalId).catch((error: unknown) => error));
      }
      first.page.close();
      const entries = bed.module.get(OpenTerminalsService);
      await vi.waitFor(() => {
        expect(entries.unwatched(SESSION_ID)).not.toBeNull();
      });

      const again = offer();
      const frames = framesOf(again.page);
      const opened = open(again.terminalId);
      gate.resolve();

      await expect(opened).resolves.toBeUndefined();
      await Promise.all(left);
      (await bed.claudeAt(0)).emit("hello");
      await vi.waitFor(() => {
        expect(JSON.stringify(frames)).toContain("hello");
      });
      expect(bed.ptys.spawned).toHaveLength(1);
      await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBeNull();
    },
  );

  it("starts the step itself when the start its page asked for was refused", async () => {
    const refused = Promise.withResolvers<never>();
    const pass = await createTaskAskingToLaunch();
    vi.spyOn(sessions, "start").mockImplementationOnce(() => refused.promise);
    const opening = open(offer().terminalId).catch((error: unknown) => error);
    await pass();
    await pause(GRACE_MS);

    refused.reject(new SessionAlreadyRunningException("another one runs"));

    await opening;
    await bed.claudeAt(0);
    await expect(bed.failureOf(SESSION_ID, 0)).resolves.toBeNull();
  });

  it("starts nothing for a step stopped while the terminal before it closed", async () => {
    const terminals = bed.module.get(TerminalService);
    await createTask();
    await live(0);
    const reap = Promise.withResolvers<void>();
    const ptys = bed.module.get(PtyService);
    const stop = ptys.stop.bind(ptys);
    vi.spyOn(ptys, "stop").mockImplementationOnce(async (pty) => {
      await reap.promise;
      return stop(pty);
    });
    const { terminalId } = offer();
    await open(terminalId);
    const closing = terminals.close({ terminalId });
    const start = new AbortController();
    const again = vi.spyOn(sessions, "start");
    const starting = terminals
      .startUnwatched({
        sessionId: SESSION_ID,
        runId: "run",
        kept: false,
        signal: start.signal,
      })
      .catch((error: unknown) => error);

    start.abort(new Error("stopped"));
    reap.resolve();
    await closing;

    await expect(starting).resolves.toMatchObject({ message: "stopped" });
    expect(again).not.toHaveBeenCalled();
  });

  it("closes the terminal whose claude ended when its page goes, though its step still runs", async () => {
    await createTask();
    const claude = await live(0);
    const { terminalId } = offer();
    await open(terminalId);
    const entries = bed.module.get(OpenTerminalsService);
    vi.spyOn(bed.flows, "stepPlayedBy").mockResolvedValue({
      runId: "run",
      taskId: TASK_ID,
      seq: 0,
    });
    const [entry] = entries.ofSession(SESSION_ID);
    entry?.terminal.detach(new Date());
    claude.exit({ code: 0, signal: null, error: null });
    await vi.waitFor(() => {
      expect(entry?.programEnded).toBe(true);
    });

    bed.terminals.pageGone();

    await vi.waitFor(() => {
      expect(entries.ofSession(SESSION_ID)).toEqual([]);
    });
  });

  it("fails no step when the app quits, whether or not its page went first", async () => {
    await createTask();
    const claude = await live(0);
    await open(offer().terminalId);
    const failed = vi.spyOn(bed.flows, "stepFailed");
    const rows = vi.spyOn(bed.logger, "warn");

    bed.terminals.pageGone();
    await sessions.quitting();
    await bed.module.close();

    expect(claude.disposed).toBe(false);
    expect(sessions.isLive(SESSION_ID)).toBe(false);
    expect(failed).not.toHaveBeenCalled();
    expect(rows).not.toHaveBeenCalledWith(
      "the session of a flow step ended before the step",
      expect.anything(),
    );
  });
});
