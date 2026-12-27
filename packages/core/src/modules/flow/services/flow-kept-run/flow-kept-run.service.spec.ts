import { EventBus, ofType } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowToolStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-tool-step-started.event";
import { IN_APP_ANSWERER } from "@repo/core/modules/flow/domain/flow/answerer.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowKeptRunService } from "@repo/core/modules/flow/services/flow-kept-run/flow-kept-run.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const PART = "#!/bin/sh\nexit 0\n";
const CHOICE = 3;
const NEXT = 4;

const VARIANTS = `version: 2
steps:
  - run: ./scripts/part.sh
    id: parts
    foreach: |
      api
      web
    workspace: own
  - choose: \${{ steps.parts.outputs }}
    id: pick
    ask: Which part goes on?
    merge: winner
`;

const LAST = `steps:
  - run: ./scripts/part.sh
    id: last
`;

const FLOWS = {
  script: `${VARIANTS}  - run: ./scripts/part.sh\n    id: after\n`,
  skill: `${VARIANTS}  - skill: implement\n`,
  tool: `${VARIANTS}  - tool: tidy\n`,
  sub: `${VARIANTS}  - flow: /last\n`,
  last: LAST,
  chosen: VARIANTS.replace(
    "steps:\n",
    "steps:\n  - run: ./scripts/part.sh\n    id: before\n",
  ),
  outer: `steps:\n  - flow: /chosen\n  - run: ./scripts/part.sh\n    id: after\n`,
  plain: `steps:\n  - run: ./scripts/part.sh\n    id: first\n  - run: ./scripts/part.sh\n    id: second\n`,
};

describe("FlowKeptRunService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let started: { runId: string; seq: number; attempt: number }[];
  let begun: Set<string>;

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    started = [];
    begun = new Set();
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe(({ props: { runId, seq, attempt } }) =>
        started.push({ runId, seq, attempt }),
      );
    flows.tellsBegunScriptsWith(({ runId, seq, attempt }) =>
      Promise.resolve(begun.has([runId, seq, attempt].join("/"))),
    );
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(
      `${FLOW_BED_ROOT}/.verdikt/flows`,
      Object.entries(FLOWS).map(([name, text]) => ({ name, text })),
    );
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/part.sh": PART });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/part.sh",
      content: PART,
      fingerprint: trust.fingerprintOf(PART),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function storedRun(runId: string): Promise<FlowRunAggregate> {
    const run = await bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(runId);
    if (run === null) {
      throw new Error("the run is not stored");
    }
    return run;
  }

  async function scriptEnds(runId: string, seq: number): Promise<void> {
    await flows.scriptStepEnded({
      runId,
      seq,
      status: "success",
      outputs: {},
    });
  }

  async function launched(flow: string): Promise<string> {
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      startRef: null,
      orgId: null,
      id: TASK_ID,
      prompt: `/${flow}`,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    return vi.waitFor(() => {
      expect(started.length).toBeGreaterThan(0);
      return started[0]?.runId ?? "";
    });
  }

  async function onChoice(flow: string): Promise<string> {
    const runId = await launched(flow);
    await vi.waitFor(() => {
      expect(started).toHaveLength(2);
    });
    const lanes = started.splice(0);
    for (const { seq } of lanes) {
      await scriptEnds(runId, seq);
    }
    await vi.waitFor(async () => {
      expect((await storedRun(runId)).status).toBe("suspended");
    });
    return runId;
  }

  async function keeps(runId: string, choice = CHOICE): Promise<void> {
    const seq = (await storedRun(runId)).currentStep()?.seq ?? 0;
    expect(seq).toBe(choice);
    await bed.module.get(FlowStepAnswerService).answered({
      runId,
      seq,
      answer: "api",
      fields: {},
      answerer: IN_APP_ANSWERER,
    });
  }

  async function leftOnNext(flow: string): Promise<string> {
    const runId = await onChoice(flow);
    await keeps(runId);
    await vi.waitFor(async () => {
      expect((await storedRun(runId)).currentStep()?.seq).toBe(NEXT);
    });
    started.length = 0;
    return runId;
  }

  async function startsAgain(): Promise<void> {
    await bed.module.get(SessionService).onApplicationBootstrap();
    await flows.onApplicationBootstrap();
  }

  function keepIsHeld() {
    return vi.spyOn(flows, "variantKept").mockResolvedValue();
  }

  it("records no failure of a keep Verdikt cuts as it quits, and finishes it at the next start, up to the next step", async () => {
    const runId = await onChoice("script");
    const held = keepIsHeld();
    await keeps(runId);
    await vi.waitFor(() => {
      expect(held).toHaveBeenCalledOnce();
    });
    held.mockRestore();
    const quitting = vi
      .spyOn(bed.module.get(SessionService), "isQuitting")
      .mockReturnValue(true);

    await flows.variantKept({
      runId,
      seq: CHOICE,
      outcome: { kind: "failed", reason: "Git could not merge." },
    });
    await flows.stepFailed({
      runId,
      seq: CHOICE,
      reason: "The worktree could not be handled.",
      err: null,
    });

    expect((await storedRun(runId)).variantRequest()?.kind).toBe("keeping");
    quitting.mockRestore();
    await startsAgain();
    expect(flows.tasksOfKeptRuns()).toEqual([TASK_ID]);
    expect(started).toEqual([]);
  });

  it("records a keep that ends well as Verdikt quits", async () => {
    const runId = await onChoice("script");
    vi.spyOn(bed.module.get(SessionService), "isQuitting").mockReturnValue(
      true,
    );

    await keeps(runId);

    await vi.waitFor(async () => {
      expect((await storedRun(runId)).currentStep()?.seq).toBe(NEXT);
    });
  });

  it("starts the script after a kept variant that never began, in its first attempt, with the task on", async () => {
    const runId = await leftOnNext("script");

    await startsAgain();

    expect((await storedRun(runId)).status).toBe("running");
    expect(flows.tasksOfKeptRuns()).toEqual([TASK_ID]);
    expect(started).toEqual([]);
    await flows.keptRunsGoOn();
    expect(started).toEqual([{ runId, seq: NEXT, attempt: 0 }]);
    expect(flows.tasksOfKeptRuns()).toEqual([]);
    await expect(bed.module.get(TaskService).stateOf(TASK_ID)).resolves.toBe(
      "on",
    );
  });

  it("never starts again by itself a script a crash cut: its step waits for the user", async () => {
    const runId = await leftOnNext("script");
    begun.add(`${runId}/${String(NEXT)}/0`);

    await startsAgain();
    await flows.keptRunsGoOn();

    expect((await storedRun(runId)).status).toBe("interrupted");
    expect(flows.tasksOfKeptRuns()).toEqual([]);
    expect(started).toEqual([]);
  });

  async function quits(): Promise<void> {
    await bed.module.get(FlowKeptRunService).onModuleDestroy();
  }

  it("starts again, in a new attempt, the script a quit cut right after the keep", async () => {
    const runId = await leftOnNext("script");
    begun.add(`${runId}/${String(NEXT)}/0`);

    await quits();
    await startsAgain();
    await flows.keptRunsGoOn();

    expect((await storedRun(runId)).status).toBe("running");
    expect(started).toEqual([{ runId, seq: NEXT, attempt: 1 }]);
  });

  it("starts again, in a new session, the skill step a quit cut right after the keep", async () => {
    const sessions = bed.module.get(SessionService);
    const runId = await leftOnNext("skill");
    const cut = (await storedRun(runId)).stepAt(NEXT)?.sessionId ?? "";
    await vi.waitFor(async () => {
      await expect(sessions.firstStartOf(cut)).resolves.toBe("awaited");
    });
    vi.spyOn(sessions, "firstStartOf").mockResolvedValueOnce("none");

    await quits();
    await startsAgain();
    await flows.keptRunsGoOn();

    const run = await storedRun(runId);
    const again = run.stepAt(NEXT)?.sessionId ?? "";
    expect(run.status).toBe("running");
    expect(again).not.toBe(cut);
    await expect(sessions.firstStartOf(again)).resolves.toBe("awaited");
  });

  describe("before a tool step", () => {
    let tools: { seq: number; attempt: number }[];

    beforeEach(() => {
      tools = [];
      bed.toolDisk.put(`${FLOW_BED_ROOT}/.verdikt/tools/tidy.py`, "print(1)\n");
      bed.module
        .get(EventBus)
        .pipe(ofType(FlowToolStepStartedEvent))
        .subscribe(({ props: { seq, attempt } }) =>
          tools.push({ seq, attempt }),
        );
    });

    async function leftOnTool(hasBegun: boolean): Promise<string> {
      const service = bed.module.get(ToolService);
      const offered = await service.projectAt({
        root: FLOW_BED_ROOT,
        commit: null,
      });
      await service.trustShown(
        { root: FLOW_BED_ROOT, tools: offered },
        offered,
      );
      const runId = await leftOnNext("tool");
      tools.length = 0;
      vi.spyOn(service, "stepBegan").mockResolvedValue(hasBegun);
      return runId;
    }

    it.each([
      { how: "a quit", leave: quits },
      { how: "a crash", leave: () => Promise.resolve() },
    ])(
      "starts the tool that never began before $how, once, in its first attempt",
      async ({ leave }) => {
        const runId = await leftOnTool(false);

        await leave();
        await startsAgain();
        await flows.keptRunsGoOn();

        expect((await storedRun(runId)).status).toBe("running");
        expect(tools).toEqual([{ seq: NEXT, attempt: 0 }]);
      },
    );

    it("starts the tool that never began however long after the keep Verdikt quit", async () => {
      const runId = await leftOnTool(false);
      bed.clock.advance(6 * 60 * 60_000);

      await quits();
      await startsAgain();
      await flows.keptRunsGoOn();

      expect((await storedRun(runId)).status).toBe("running");
      expect(tools).toEqual([{ seq: NEXT, attempt: 0 }]);
    });

    it.each([
      { how: "a quit", leave: quits },
      { how: "a crash", leave: () => Promise.resolve() },
    ])(
      "never runs twice by itself a tool $how cut: its step waits for the user",
      async ({ leave }) => {
        const runId = await leftOnTool(true);

        await leave();
        await startsAgain();
        await flows.keptRunsGoOn();

        const run = await storedRun(runId);
        expect(run.status).toBe("interrupted");
        expect(run.stepAt(NEXT)?.attempt).toBe(0);
        expect(tools).toEqual([]);
      },
    );
  });

  it("leaves interrupted a script a quit cuts long after the keep", async () => {
    const runId = await leftOnNext("script");
    begun.add(`${runId}/${String(NEXT)}/0`);
    bed.clock.advance(6000);

    await quits();
    await startsAgain();
    await flows.keptRunsGoOn();

    expect((await storedRun(runId)).status).toBe("interrupted");
    expect(started).toEqual([]);
  });

  it("starts no cut step again when its task was turned off before the quit", async () => {
    const runId = await leftOnNext("script");
    begun.add(`${runId}/${String(NEXT)}/0`);
    await bed.module.get(TaskService).turnOff(TASK_ID);

    await quits();

    expect((await storedRun(runId)).stepAt(NEXT)?.attempt).toBe(0);
  });

  it("starts the session of the skill step after a kept variant, whether it was created or not", async () => {
    const sessions = bed.module.get(SessionService);
    const create = sessions.create.bind(sessions);
    const creating = vi
      .spyOn(sessions, "create")
      .mockRejectedValueOnce(new Error("quitting"))
      .mockImplementation((...input) => create(...input));
    const quitting = vi.spyOn(sessions, "isQuitting");
    const runId = await onChoice("skill");
    quitting.mockReturnValue(true);
    await keeps(runId);
    const sessionId = await vi.waitFor(async () => {
      expect(creating).toHaveBeenCalledOnce();
      const step = (await storedRun(runId)).currentStep();
      expect(step?.seq).toBe(NEXT);
      return step?.sessionId ?? "";
    });
    await expect(sessions.titleOf(sessionId)).resolves.toBeNull();
    quitting.mockReturnValue(false);

    await startsAgain();
    await flows.keptRunsGoOn();

    await expect(sessions.firstStartOf(sessionId)).resolves.toBe("awaited");
    await startsAgain();
    expect(flows.tasksOfKeptRuns()).toEqual([TASK_ID]);
    await flows.keptRunsGoOn();
    expect((await storedRun(runId)).status).toBe("running");
  });

  it("starts the first step of the sub-flow after a kept variant", async () => {
    const runId = await leftOnNext("sub");
    const child = await vi.waitFor(async () => {
      const [run] = await flows.taskRuns([TASK_ID]);
      const sub = run?.steps.at(-1)?.sub ?? null;
      expect(sub?.steps).toHaveLength(1);
      return sub?.runId ?? "";
    });
    started.length = 0;

    await startsAgain();
    await flows.keptRunsGoOn();

    expect((await storedRun(runId)).status).toBe("running");
    expect(started).toEqual([{ runId: child, seq: 0, attempt: 0 }]);
  });

  it("starts again the step after a sub-flow whose last step kept a variant", async () => {
    const child = await launched("outer");
    await scriptEnds(child, 0);
    await vi.waitFor(() => {
      expect(started).toHaveLength(3);
    });
    await scriptEnds(child, 2);
    await scriptEnds(child, 3);
    await vi.waitFor(async () => {
      expect((await storedRun(child)).status).toBe("suspended");
    });
    await keeps(child, CHOICE + 1);
    const parent = (await storedRun(child)).parent()?.runId ?? "";
    await vi.waitFor(() => {
      expect(started.splice(3)).toEqual([
        { runId: parent, seq: 1, attempt: 0 },
      ]);
    });
    begun.add(`${parent}/1/0`);

    await quits();
    await startsAgain();
    await flows.keptRunsGoOn();

    expect(flows.tasksOfKeptRuns()).toEqual([]);
    expect((await storedRun(parent)).status).toBe("running");
    expect(started.splice(3)).toEqual([{ runId: parent, seq: 1, attempt: 1 }]);
  });

  it("leaves a run paused: the keep ends, nothing starts and its task is not kept on", async () => {
    const runId = await onChoice("script");
    await bed.module.get(FlowRunControlService).pause(runId);
    const held = keepIsHeld();
    await keeps(runId);
    await vi.waitFor(() => {
      expect(held).toHaveBeenCalledOnce();
    });
    held.mockRestore();
    await startsAgain();

    expect(flows.tasksOfKeptRuns()).toEqual([]);
    await flows.variantKept({
      runId,
      seq: CHOICE,
      outcome: { kind: "kept" },
    });

    const run = await storedRun(runId);
    expect(run.isPaused()).toBe(true);
    expect(run.status).toBe("waiting");
    expect(started).toEqual([]);
  });

  it("interrupts a step that never began when no variant was kept before it", async () => {
    const runId = await launched("plain");
    await scriptEnds(runId, 0);
    started.length = 0;

    await startsAgain();
    await flows.keptRunsGoOn();

    expect((await storedRun(runId)).status).toBe("interrupted");
    expect(started).toEqual([]);
  });

  it("interrupts the step after a kept variant when its task is off", async () => {
    const runId = await leftOnNext("script");
    await bed.module.get(TaskService).turnOff(TASK_ID);

    await startsAgain();

    expect(flows.tasksOfKeptRuns()).toEqual([]);
    expect((await storedRun(runId)).status).toBe("interrupted");
  });

  it("interrupts the step after a kept variant when its task cannot be turned on", async () => {
    const runId = await leftOnNext("script");
    await startsAgain();
    vi.spyOn(bed.module.get(FlowTaskTurnService), "turnOn").mockRejectedValue(
      new Error("disk full"),
    );

    await flows.keptRunsGoOn();

    expect((await storedRun(runId)).status).toBe("interrupted");
    expect(started).toEqual([]);
  });
});
