import { existsSync, readFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { FlowService } from "@repo/core/modules/flow/flow.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { LaunchWaitService } from "@repo/core/modules/script/services/launch-wait/launch-wait.service";
import {
  type StepChannel,
  StepChannelService,
} from "@repo/core/modules/script/services/step-channel/step-channel.service";
import {
  TOOL_CALLER_TIMINGS,
  type ToolCallerTimings,
} from "@repo/core/modules/script/services/tool-caller/tool-caller.config";
import { SessionService } from "@repo/core/modules/session/session.service";
import { USUAL_RULES } from "@repo/core/modules/tool/tool.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type AskedToolQuestion,
  bootRealTools,
  openToolQuestions,
  type RealToolBed,
  realToolsFolder,
} from "@repo/core/test-utils/real-tool-testing";
import {
  askTool,
  openedHookToken,
} from "@repo/core/test-utils/tool-command-testing";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-0000000000bb";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const LANE = "0190a3c2-7b1e-7c00-9000-000000000002";
const RUN = "0190a3c2-7b1e-7c00-8000-0000000000ee";
const SLOW_MS = 30_000;
const WAIT = { timeout: 10_000, interval: 10 };
const LONG_LOOP = "touch started; while [ ! -f go ]; do sleep 0.05; done";
const PREPARING =
  "This task is still being prepared. Run the same command again in a moment.";

function tokenOf({ env }: StepChannel): string {
  return env.VERDIKT_HOOK_TOKEN ?? "";
}

describe("the caller of a tool command", { timeout: SLOW_MS }, () => {
  let top: string;
  let tree: string;
  let bed: RealToolBed;
  let timings: ToolCallerTimings;
  let settled: MockInstance<WorktreeService["settled"]>;
  let launched: MockInstance<LaunchWaitService["settledInWorktree"]>;
  let isLive: MockInstance<SessionService["isLive"]>;

  beforeEach(async () => {
    top = await realToolsFolder();
    tree = join(top, "tree");
    await mkdir(tree, { recursive: true });
    timings = { handsBackMs: SLOW_MS, callerEndsMs: 0, pollMs: 1 };
    bed = await bootRealTools({
      top,
      imports: [CoreScriptModule],
      overrides: [{ provide: TOOL_CALLER_TIMINGS, useValue: timings }],
    });
    settled = vi
      .spyOn(bed.module.get(WorktreeService, { strict: false }), "settled")
      .mockResolvedValue({
        kind: "ready",
        place: { path: tree, repoId: bed.repoId },
      });
    launched = vi
      .spyOn(
        bed.module.get(LaunchWaitService, { strict: false }),
        "settledInWorktree",
      )
      .mockResolvedValue();
    isLive = vi
      .spyOn(bed.module.get(SessionService, { strict: false }), "isLive")
      .mockReturnValue(true);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(top, { recursive: true, force: true });
  });

  function put(name: string, ...lines: string[]): Promise<string> {
    return bed.put(`tree/.verdikt/tools/${name}`, `${lines.join("\n")}\n`);
  }

  function flows(): FlowService {
    return bed.module.get(FlowService, { strict: false });
  }

  async function sessionToken(laneId: string | null = null): Promise<string> {
    const sessions = bed.module.get(SessionService, { strict: false });
    await sessions.create({
      id: SESSION,
      taskId: TASK,
      laneId,
      prompt: "look for the videos",
      agent: "claude",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
    return openedHookToken(bed.module, { sessionId: SESSION, taskId: TASK });
  }

  function scriptChannel(attempt = 1): Promise<StepChannel> {
    return bed.module.get(StepChannelService, { strict: false }).open(
      {
        taskId: TASK,
        runId: RUN,
        seq: 2,
        attempt,
        flow: "ship",
        declared: null,
      },
      { path: tree, repoId: bed.repoId },
    );
  }

  async function scriptToken(): Promise<string> {
    return tokenOf(await scriptChannel());
  }

  function ask(
    token: string,
    words: readonly string[],
  ): ReturnType<typeof askTool> {
    return askTool(bed.module, { token, words });
  }

  function asked(
    kind: AskedToolQuestion["ask"]["kind"],
  ): Promise<AskedToolQuestion> {
    return vi.waitFor(async () => {
      const question = (await openToolQuestions(bed.tools)).find(
        (one) => one.ask.kind === kind,
      );
      if (question === undefined) {
        throw new Error(`no question about ${kind} is open`);
      }
      return question;
    }, WAIT);
  }

  async function reply(
    kind: AskedToolQuestion["ask"]["kind"],
    answer: "yes" | "no" = "yes",
  ): Promise<void> {
    const { id } = await asked(kind);
    await bed.tools.answer({
      questionId: id,
      answer,
      keepWhileEditing: false,
      secret: null,
    });
  }

  it("is the session of the token, by the name of its agent, in the worktree of its task", async () => {
    await put("go.sh", "pwd");
    const token = await sessionToken();

    const run = ask(token, ["run", "go"]);
    await reply("trust");

    await expect(run).resolves.toEqual({ code: 0, out: tree, err: "" });
    expect((await bed.tools.taskCalls(TASK)).calls).toMatchObject([
      {
        caller: {
          kind: "agent",
          taskId: TASK,
          sessionId: SESSION,
          agent: "Claude",
        },
      },
    ]);
  });

  it("is the step of the token for a script, which skips no question", async () => {
    await put("go.sh", "# Go.", "# confirm: true", "touch started");
    const token = await scriptToken();

    const run = ask(token, ["run", "go"]);
    await reply("trust");
    await reply("confirm", "no");

    await expect(run).resolves.toEqual({
      code: 1,
      out: "",
      err: "You chose not to run it.",
    });
    expect(existsSync(join(tree, "started"))).toBe(false);
    expect((await bed.tools.taskCalls(TASK)).calls).toMatchObject([
      {
        caller: {
          kind: "flow",
          taskId: TASK,
          runId: RUN,
          stepSeq: 2,
          attempt: 1,
          flow: "ship",
        },
      },
    ]);
  });

  it("never passes a trust, for a session or a script", async () => {
    await put("go.sh", "touch started");
    const tokens = [await sessionToken(), await scriptToken()];

    for (const token of tokens) {
      for (const words of [
        ["trust", "go"],
        ["answer", "go", "yes"],
      ]) {
        await expect(ask(token, words)).resolves.toMatchObject({ code: 2 });
      }
      const run = ask(token, ["run", "go", "--trusts", "--caller=person"]);
      await reply("trust", "no");
      await expect(run).resolves.toMatchObject({ code: 1 });
    }

    await expect(
      bed.module.get(TrustService, { strict: false }).trusted(),
    ).resolves.toEqual([]);
    expect(existsSync(join(tree, "started"))).toBe(false);
  });

  it("follows the rules of the flow its session or its script plays", async () => {
    await put("go.sh", "echo done");
    const trusting = { ...USUAL_RULES, flowTrusts: true };
    const ofSession = vi
      .spyOn(flows(), "toolRulesOf")
      .mockResolvedValue(trusting);
    const ofRun = vi
      .spyOn(flows(), "stepToolRulesOf")
      .mockResolvedValue(trusting);

    for (const token of [await sessionToken(), await scriptToken()]) {
      await expect(ask(token, ["run", "go"])).resolves.toMatchObject({
        code: 0,
        out: "done",
      });
    }

    expect(ofSession).toHaveBeenCalledExactlyOnceWith(SESSION, "go");
    expect(ofRun).toHaveBeenCalledExactlyOnceWith(RUN, "go");
  });

  it("runs in the worktree of its lane", async () => {
    const lane = join(top, "lane");
    await bed.put("lane/.verdikt/tools/go.sh", "pwd\n");
    vi.spyOn(
      bed.module.get(WorktreeService, { strict: false }),
      "lanesOfTask",
    ).mockResolvedValue([
      { laneId: LANE, runId: RUN, seq: 1, taskId: TASK, name: "a", path: lane },
    ]);
    const token = await sessionToken(LANE);

    const run = ask(token, ["run", "go"]);
    await reply("trust");

    await expect(run).resolves.toMatchObject({ code: 0, out: lane });
  });

  describe("in a worktree that is not ready", () => {
    it("waits for launch.sh before a run, not before a list", async () => {
      await put("go.sh", "echo done");
      const token = await sessionToken();
      const launch = Promise.withResolvers<void>();
      launched.mockReturnValue(launch.promise);

      await expect(ask(token, ["list"])).resolves.toMatchObject({ code: 0 });
      const run = ask(token, ["run", "go"]);
      await vi.waitFor(() => {
        expect(launched).toHaveBeenCalledTimes(1);
      });
      expect((await bed.tools.taskCalls(TASK)).calls).toEqual([]);

      launch.resolve();
      await reply("trust");
      await expect(run).resolves.toMatchObject({ code: 0, out: "done" });
    });

    it("hands back when it takes too long, and says to come back", async () => {
      timings.handsBackMs = 50;
      const token = await sessionToken();
      settled.mockRestore();

      await expect(ask(token, ["list"])).resolves.toEqual({
        code: 5,
        out: "",
        err: PREPARING,
      });
    });

    it("says that the worktree could not be created", async () => {
      settled.mockResolvedValue({ kind: "failed", failure: "base-missing" });

      await expect(ask(await sessionToken(), ["run", "go"])).resolves.toEqual({
        code: 1,
        out: "",
        err: "The worktree of this task could not be created, so no tool can run in it.",
      });
    });
  });

  it("hands back a long run before the HTTP limits, with the line that waits for it", async () => {
    timings.handsBackMs = 1500;
    await put("go.sh", LONG_LOOP, "echo done");
    const token = await sessionToken();

    const run = ask(token, ["run", "go"]);
    await reply("trust");
    const handed = await run;

    expect(handed).toMatchObject({ code: 5, out: "" });
    const callId = /tool wait (?<id>\S+)$/u.exec(handed?.err ?? "")?.groups?.id;
    timings.handsBackMs = SLOW_MS;
    const rest = ask(token, ["wait", callId ?? ""]);
    await bed.put("tree/go", "");
    await expect(rest).resolves.toMatchObject({ code: 0, out: "done" });
  });

  async function interruptedRun(): Promise<string | undefined> {
    await put("go.sh", LONG_LOOP);
    const token = await sessionToken();
    const command = new AbortController();
    const run = askTool(bed.module, {
      token,
      words: ["run", "go"],
      left: command.signal,
    });
    await reply("trust");
    await started();

    command.abort();
    await run;
    return (await bed.tools.taskCalls(TASK)).calls[0]?.status;
  }

  async function started(): Promise<void> {
    await vi.waitFor(() => {
      expect(existsSync(join(tree, "started"))).toBe(true);
    }, WAIT);
  }

  it("stops when the agent interrupts its command and goes on", async () => {
    await expect(interruptedRun()).resolves.toBe("failed");
  });

  it("goes on when its session ends a little after its command", async () => {
    timings.callerEndsMs = SLOW_MS;
    isLive.mockReturnValueOnce(true).mockReturnValueOnce(true);
    isLive.mockReturnValue(false);

    await expect(interruptedRun()).resolves.toBe("running");
  });

  it("goes on when Verdikt closes its session, however long the agent takes to end", async () => {
    vi.spyOn(
      bed.module.get(SessionService, { strict: false }),
      "isLeaving",
    ).mockReturnValue(true);

    await expect(interruptedRun()).resolves.toBe("running");
  });

  it("opens no call for a session that ended while it waited for launch.sh", async () => {
    await put("go.sh", "touch started");
    const token = await sessionToken();
    const launch = Promise.withResolvers<void>();
    launched.mockReturnValue(launch.promise);
    const run = ask(token, ["run", "go"]);
    await vi.waitFor(() => {
      expect(launched).toHaveBeenCalledTimes(1);
    });

    isLive.mockReturnValue(false);
    launch.resolve();

    await expect(run).resolves.toMatchObject({ code: 1 });
    expect((await bed.tools.taskCalls(TASK)).calls).toEqual([]);
  });

  describe("for a script of a flow", () => {
    it("waits for the end of the tool, however long it takes", async () => {
      timings.handsBackMs = 1;
      await put("go.sh", LONG_LOOP, "echo done");
      const run = ask(await scriptToken(), ["run", "go"]);
      await reply("trust");
      await started();
      await bed.put("tree/go", "");

      await expect(run).resolves.toEqual({ code: 0, out: "done", err: "" });
    });

    it("closes its question with its step, so that a retry asks once and runs once", async () => {
      await put("go.sh", "echo ran >> ran");
      const first = await scriptChannel(1);
      const left = ask(tokenOf(first), ["run", "go"]);
      await asked("trust");

      await first.close();

      expect(bed.tools.flowQuestions()).toEqual([]);
      await expect(left).resolves.toMatchObject({
        code: 1,
        err: "It did not run: the script that asked for it ended.",
      });

      const again = ask(tokenOf(await scriptChannel(2)), ["run", "go"]);
      await reply("trust");
      await expect(again).resolves.toMatchObject({ code: 0 });
      expect(readFileSync(join(tree, "ran"), "utf8")).toBe("ran\n");
      expect(await openToolQuestions(bed.tools)).toEqual([]);
    });

    it("stops the tool that runs once its step ends", async () => {
      await put("go.sh", LONG_LOOP);
      const channel = await scriptChannel();
      const run = ask(tokenOf(channel), ["run", "go"]);
      await reply("trust");
      await started();

      await channel.close();

      await expect(run).resolves.toMatchObject({ code: 1 });
      expect((await bed.tools.taskCalls(TASK)).calls).toMatchObject([
        { status: "failed", ending: "stopped" },
      ]);
    });

    it("opens no call once its step has ended, even for a command that came before", async () => {
      await put("go.sh", "touch started");
      const channel = await scriptChannel();
      const rules = Promise.withResolvers<typeof USUAL_RULES>();
      const read = vi
        .spyOn(flows(), "stepToolRulesOf")
        .mockReturnValue(rules.promise);
      const run = ask(tokenOf(channel), ["run", "go"]);
      await vi.waitFor(() => {
        expect(read).toHaveBeenCalledTimes(1);
      });

      await channel.close();
      rules.resolve(USUAL_RULES);

      await expect(run).resolves.toMatchObject({ code: 1 });
      expect((await bed.tools.taskCalls(TASK)).calls).toEqual([]);
    });
  });
});
