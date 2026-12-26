import { EventBus, ofType } from "@nestjs/cqrs";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FLOW_STOP_TIMINGS } from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.config";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { LaneWorktreeReadyEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-ready.event";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { fakeScriptsOf } from "@repo/core/test-utils/script-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const DONE_REPLY = "The build is done.\n\n<verdikt-step-done/>";
const TRY = "#!/bin/sh\nexit 0\n";
const LAUNCH = "#!/bin/sh\nsleep 600\n";
const WORKFLOW_PATH = ".verdikt/flows/ship-deep.js";
const WORKFLOW = "export const meta = { name: 'ship-deep' };\n";

const SKILL_LANES = `steps:
  - skill: research
    then: goes-on
  - skill: implement
    id: draft
    workspace: own
    foreach: |
      careful
      terse
    then: goes-on
  - choose: \${{ steps.draft.outputs }}
    id: pick
    ask: Which one goes on?
    merge: winner
`;

const SCRIPT_LANES = SKILL_LANES.replace(
  "  - skill: implement\n",
  "  - run: ./scripts/try.sh\n",
).replace("      terse\n    then: goes-on\n", "      terse\n");

const DEEP = `steps:
  - workflow: ship-deep
    args: deep $ARGUMENTS
`;

const PAIR = `steps:
  - skill: research
  - skill: implement
`;

const PARENT = `steps:
  - skill: research
  - flow: /final
`;

const FINAL = `steps:
  - skill: implement
`;

describe("FlowRunStopService, through FlowRunControlService", () => {
  let bed: FlowBed;
  let sessions: SessionService;
  let worktrees: WorktreeService;
  let control: FlowRunControlService;
  let hookToken: string;
  let told: object[];

  beforeEach(async () => {
    bed = await bootFlows({
      imports: [CoreScriptModule],
      overrides: [
        {
          provide: FLOW_STOP_TIMINGS,
          useValue: { archiveWaitMs: 100, shutdownWaitMs: 50 },
        },
      ],
    });
    bed.shell.launchEnv = { ...bed.shell.launchEnv, HOME: "/home/fake" };
    sessions = bed.module.get(SessionService);
    worktrees = bed.module.get(WorktreeService);
    control = bed.module.get(FlowRunControlService);
    told = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowRunEndedEvent, FlowStepFailedEvent))
      .subscribe((event) => told.push(event));
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "skill-lanes", text: SKILL_LANES },
      { name: "script-lanes", text: SCRIPT_LANES },
      { name: "deep", text: DEEP },
      { name: "pair", text: PAIR },
      { name: "parent", text: PARENT },
      { name: "final", text: FINAL },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { [WORKFLOW_PATH]: WORKFLOW });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: WORKFLOW_PATH,
      content: WORKFLOW,
      fingerprint: trust.fingerprintOf(WORKFLOW),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function launched(prompt: string): Promise<string> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    const run = await vi.waitUntil(() =>
      bed.queries.execute(new GetFlowRunQuery({ sessionId: SESSION_ID })),
    );
    await sessions.start({ sessionId: SESSION_ID }, (start) => {
      hookToken = start.env.VERDIKT_HOOK_TOKEN ?? "";
      return Promise.resolve(null);
    });
    return run.runId;
  }

  async function handedToLanes(runId: string): Promise<string[]> {
    bed.receiver.deliver({
      token: hookToken,
      event: "Stop",
      body: { last_assistant_message: DONE_REPLY },
    });
    const runs = bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    return vi.waitUntil(async () => {
      const run = await runs.getById(runId);
      const ids = [2, 3].flatMap((seq) => run?.stepAt(seq)?.sessionId ?? []);
      return ids.length === 2 ? ids : null;
    });
  }

  async function onLanes(): Promise<{ runId: string; lanes: string[] }> {
    const runId = await launched("/skill-lanes add a button");
    const lanes = await handedToLanes(runId);
    for (const sessionId of lanes) {
      await sessions.start({ sessionId }, () => Promise.resolve(null));
    }
    return { runId, lanes };
  }

  async function onSessions(): Promise<string[]> {
    const views = (await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? [];
    return views.flatMap(({ id, state }) => (state === "on" ? [id] : []));
  }

  function laneCount(): Promise<number> {
    return worktrees.lanesOfTask(TASK_ID).then((lanes) => lanes.length);
  }

  async function statuses(runId: string) {
    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(runId);
    return {
      run: run?.status,
      steps: run?.steps.map(({ status }) => status),
    };
  }

  it("turns off the session of a workflow step it cancels, and tells the user of no failed step", async () => {
    const runId = await launched("/deep the button");
    await expect(onSessions()).resolves.toEqual([SESSION_ID]);

    await control.stop(runId);

    await vi.waitFor(async () => {
      await expect(onSessions()).resolves.toEqual([]);
    });
    await sessions.ended(SESSION_ID, null);
    await expect(statuses(runId)).resolves.toEqual({
      run: "canceled",
      steps: ["canceled"],
    });
    expect(told).toEqual([]);
  });

  function pairMade(): Promise<unknown> {
    return createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/pair a button",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
  }

  async function onNext(prompt: string): Promise<() => Promise<unknown>> {
    await launched(prompt);
    return () =>
      bed.module.get(FlowService).next({ sessionId: SESSION_ID, fromStep: 0 });
  }

  async function onAgain(): Promise<() => Promise<unknown>> {
    const runId = await launched("/pair a button");
    await control.stop(runId);
    await vi.waitFor(async () => {
      await expect(onSessions()).resolves.toEqual([]);
    });
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "pair", text: FINAL },
    ]);
    bed.clock.advance(1000);
    return () =>
      bed.commands.execute(
        new RunFlowAgainCommand({ runId, from: "base", ab: null }),
      );
  }

  describe("a Stop asked while the session of a step is being created", () => {
    it.each([
      {
        path: "first step of a new flow",
        ready: () => Promise.resolve(pairMade),
      },
      { path: "next step", ready: () => onNext("/pair a button") },
      { path: "lane", ready: () => onNext("/skill-lanes a button") },
      { path: "step of a child run", ready: () => onNext("/parent a button") },
      { path: "first step of a run again", ready: onAgain },
    ])("turns off the late session of the $path", async ({ ready }) => {
      const act = await ready();
      const runs = bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
      const before = new Set(
        ((await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? []).map(
          ({ id }) => id,
        ),
      );
      const gate = Promise.withResolvers<void>();
      const create = sessions.create.bind(sessions);
      const creating = vi
        .spyOn(sessions, "create")
        .mockImplementation(async (...input) => {
          await gate.promise;
          return create(...input);
        });
      const save = runs.save.bind(runs);
      const stops = new Map<string, Promise<boolean>>();
      vi.spyOn(runs, "save").mockImplementation(async (saved) => {
        await save(saved);
        const [run] = [saved].flat();
        const reserves = run?.steps.some(
          ({ sessionId }) => sessionId !== null && !before.has(sessionId),
        );
        if (run !== undefined && reserves && !stops.has(run.id)) {
          stops.set(run.id, control.stop(run.id));
        }
      });

      const acted = act().catch(() => null);
      await vi.waitFor(() => {
        expect(creating).toHaveBeenCalled();
      });
      gate.resolve();
      await acted;

      expect(await Promise.all(stops.values())).toEqual([true]);
      const [stoppedId = ""] = stops.keys();
      const run = await runs.getById(stoppedId);
      const late = creating.mock.calls.map(([{ id }]) => id);
      expect(run?.status).toBe("canceled");
      expect(run?.runs().sessionIds()).toEqual(expect.arrayContaining(late));
      await vi.waitFor(
        async () => {
          const on = await onSessions();
          expect(on.filter((id) => late.includes(id))).toEqual([]);
        },
        { timeout: 2000 },
      );
    });
  });

  it("stops a run whose session cannot be looked up, which keeps its session and turns it off", async () => {
    const runId = await launched("/deep the button");
    vi.spyOn(sessions, "titleOf").mockRejectedValue(
      new Error("the database is locked"),
    );

    await expect(control.stop(runId)).resolves.toBe(true);

    await vi.waitFor(async () => {
      await expect(onSessions()).resolves.toEqual([]);
    });
    await expect(statuses(runId)).resolves.toEqual({
      run: "canceled",
      steps: ["canceled"],
    });
    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(runId);
    expect(run?.stepAt(0)?.sessionId).toBe(SESSION_ID);
  });

  it("cancels every lane, turns off their sessions, and removes their worktrees", async () => {
    const { runId, lanes } = await onLanes();
    expect(await onSessions()).toEqual(expect.arrayContaining(lanes));

    await control.stop(runId);

    await vi.waitFor(async () => {
      expect((await onSessions()).filter((id) => lanes.includes(id))).toEqual(
        [],
      );
    });
    await expect(statuses(runId)).resolves.toEqual({
      run: "canceled",
      steps: ["success", "canceled", "canceled", "canceled"],
    });
    await vi.waitFor(async () => {
      await expect(laneCount()).resolves.toBe(0);
    });
    expect(told).toEqual([]);
  });

  function scriptsHeld(): {
    asked: string[];
    release: (gone: boolean) => void;
  } {
    const held = Promise.withResolvers<boolean>();
    const asked: string[] = [];
    bed.module.get(FlowService).stopsScriptsWith((run) => {
      asked.push(run.runId);
      return held.promise;
    });
    return { asked, release: held.resolve };
  }

  it("answers a stop once the run is canceled, and keeps its lane worktrees until its scripts are gone", async () => {
    const { runId } = await onLanes();
    const { asked, release } = scriptsHeld();

    await expect(control.stop(runId)).resolves.toBe(true);

    await expect(statuses(runId)).resolves.toMatchObject({ run: "canceled" });
    expect(asked).toEqual([runId]);
    await vi.waitFor(async () => {
      await expect(onSessions()).resolves.toEqual([]);
    });
    await expect(laneCount()).resolves.toBe(2);

    release(true);
    await vi.waitFor(async () => {
      await expect(laneCount()).resolves.toBe(0);
    });
  });

  it("keeps the lane worktrees, and says so in the log, when a process may still run", async () => {
    const { runId } = await onLanes();
    vi.spyOn(bed.module.get(ProcessService), "reapOwner").mockResolvedValue([
      "unconfirmed",
    ]);

    await control.stop(runId);

    await vi.waitFor(() => {
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          level: "warn",
          message:
            "the lane worktrees of a stopped run stay, since a process may still run",
          fields: expect.objectContaining({ runId }),
        }),
      );
    });
    await expect(laneCount()).resolves.toBe(2);
  });

  it("leaves the lane worktrees a restart made while the stopped ones were still going", async () => {
    const { runId } = await onLanes();
    const { release } = scriptsHeld();
    await control.stop(runId);

    await control.restart({ runId, index: 1, args: null });
    await vi.waitFor(async () => {
      await expect(laneCount()).resolves.toBe(4);
    });
    const made = (await worktrees.lanesOfTask(TASK_ID))
      .map(({ seq }) => seq)
      .filter((seq) => seq > 3);
    release(true);

    await vi.waitFor(async () => {
      await expect(laneCount()).resolves.toBe(2);
    });
    const left = await worktrees.lanesOfTask(TASK_ID);
    expect(left.map(({ seq }) => seq)).toEqual(made);
  });

  async function launchInLanes(): Promise<() => Promise<void>> {
    const { processes, scripts } = fakeScriptsOf(bed.module);
    bed.module
      .get(EventBus)
      .pipe(ofType(LaneWorktreeReadyEvent))
      .subscribe(({ path }) => {
        scripts.write(`${path}/.verdikt/launch.sh`, LAUNCH);
      });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "launch",
      content: LAUNCH,
      fingerprint: trust.fingerprintOf(LAUNCH),
    });
    return () =>
      vi.waitFor(() => {
        expect(
          processes.spawned.some(({ args }) =>
            args.includes(".verdikt/launch.sh"),
          ),
        ).toBe(true);
      });
  }

  it("ends the launch a lane still runs, so the session waiting on it gives up and the lane goes", async () => {
    const runId = await launched("/skill-lanes add a button");
    const launching = await launchInLanes();
    const [careful = ""] = await handedToLanes(runId);
    const started = sessions
      .start({ sessionId: careful }, ({ taskId, laneId }) =>
        bed.module.get(ScriptService).shellPlace({ taskId, laneId }),
      )
      .then(
        () => "started",
        (error: unknown) => String(error),
      );
    await launching();

    await expect(control.stop(runId)).resolves.toBe(true);

    await expect(started).resolves.toContain(
      "the flow run of this lane is over",
    );
    await vi.waitFor(async () => {
      await expect(onSessions()).resolves.toEqual([]);
      await expect(laneCount()).resolves.toBe(0);
    });
  });

  it("ends the launch a lane's script step still waits on, without a word of a script that could not run", async () => {
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/try.sh": TRY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/try.sh",
      content: TRY,
      fingerprint: trust.fingerprintOf(TRY),
    });
    const runId = await launched("/script-lanes add a button");
    const launching = await launchInLanes();
    bed.receiver.deliver({
      token: hookToken,
      event: "Stop",
      body: { last_assistant_message: DONE_REPLY },
    });
    await launching();

    await control.stop(runId);

    await vi.waitFor(async () => {
      await expect(laneCount()).resolves.toBe(0);
    });
    expect(bed.logger.messages("error")).toEqual([]);
    expect(told).toEqual([]);
  });

  it("does not hold an archive for longer than its wait when a script does not end", async () => {
    const { runId } = await onLanes();
    scriptsHeld();

    await bed.module.get(FlowService).stopRunsOf(TASK_ID);

    await expect(statuses(runId)).resolves.toMatchObject({ run: "canceled" });
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        message:
          "the archive of a task goes on before its flow runs are cleared",
        fields: expect.objectContaining({ taskId: TASK_ID }),
      }),
    );
  });

  it("keeps the lane worktrees while the session of a lane could not be ended, and turns off the others", async () => {
    const { runId, lanes } = await onLanes();
    const turn = sessions.turn.bind(sessions);
    vi.spyOn(sessions, "turn").mockImplementation((sessionId, state) =>
      sessionId === lanes[0]
        ? Promise.reject(new Error("the database is locked"))
        : turn(sessionId, state),
    );
    vi.spyOn(sessions, "isLive").mockImplementation(
      (sessionId) => sessionId === lanes[0],
    );

    await expect(control.stop(runId)).resolves.toBe(true);

    await vi.waitFor(async () => {
      await expect(onSessions()).resolves.not.toContain(lanes[1]);
    });
    await expect(laneCount()).resolves.toBe(2);
  });

  it("stops every unfinished run of a task, and leaves the runs of the others", async () => {
    const { runId } = await onLanes();
    const flows = bed.module.get(FlowService);

    await flows.stopRunsOf("0190a3c2-7b1e-7c00-8000-000000000002");
    await expect(statuses(runId)).resolves.toMatchObject({ run: "running" });

    await flows.stopRunsOf(TASK_ID);

    await expect(statuses(runId)).resolves.toMatchObject({ run: "canceled" });
    await expect(onSessions()).resolves.toEqual([]);
    expect(told).toEqual([]);
  });
});
