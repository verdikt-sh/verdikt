import { EventBus, ofType } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowMergeCheckEvent } from "@repo/core/modules/flow/domain/flow-run/flow-merge-check.event";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { GitService } from "@repo/core/modules/git/git.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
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
const MERGE_SEQ = 3;
const RESOLVE_SEQ = 4;

const PARTS = `steps:
  - run: ./scripts/part.sh
    id: parts
    foreach: |
      api
      web
    workspace: own
  - merge: all
  - run: ./scripts/part.sh
    id: ship
`;

describe("FlowStepHandoverService, through FlowService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let started: FlowScriptStepStartedEvent["props"][];
  let checks: FlowMergeCheckEvent["props"][];
  let hookToken: string;

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    started = [];
    checks = [];
    const events = bed.module.get(EventBus);
    events
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => started.push(event.props));
    events
      .pipe(ofType(FlowMergeCheckEvent))
      .subscribe((event) => checks.push(event.props));
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "parts", text: PARTS },
    ]);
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

  async function taskFiles(): Promise<Map<string, string>> {
    const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
    return bed.git.filesOf(place?.path ?? "");
  }

  async function onResolveSession(): Promise<string> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/parts",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(() => {
      expect(started).toHaveLength(2);
    });
    const runId = started[0]?.runId ?? "";
    const lanes = await bed.module.get(WorktreeService).lanesOfTask(TASK_ID);
    for (const lane of lanes) {
      bed.git.filesOf(lane.path).set("app.ts", `${lane.name}\n`);
      await flows.scriptStepEnded({
        runId,
        seq: lane.seq,
        status: "success",
        outputs: {},
      });
    }
    const sessionId = await vi.waitFor(async () => {
      const id = (await storedRun(runId)).stepAt(RESOLVE_SEQ)?.sessionId;
      expect(id).toBeTruthy();
      return id ?? "";
    });
    await vi.waitFor(() =>
      bed.module.get(SessionService).start({ sessionId }, (start) => {
        hookToken = start.env.VERDIKT_HOOK_TOKEN ?? "";
        return Promise.resolve(null);
      }),
    );
    return runId;
  }

  function replyEnds(reply = "The conflict is gone."): void {
    bed.receiver.deliver({
      token: hookToken,
      event: "Stop",
      body: { last_assistant_message: reply },
    });
  }

  function prompted(): void {
    bed.receiver.deliver({
      token: hookToken,
      event: "UserPromptSubmit",
      body: { prompt: "Keep both" },
    });
  }

  it("checks the files again when the reply of a resolve session ends without the step-done marker, then goes on", async () => {
    const runId = await onResolveSession();
    (await taskFiles()).set("app.ts", "both\n");

    replyEnds();

    await vi.waitFor(() => {
      expect(checks).toHaveLength(1);
    });
    expect(checks[0]).toMatchObject({ runId, seq: MERGE_SEQ, leaves: false });
    await vi.waitFor(async () => {
      expect((await storedRun(runId)).currentStep()?.stepId).toBe("ship");
    });
  });

  it("checks the files again after a prompt landed while they were being checked", async () => {
    const lanesMerged = flows.lanesMerged.bind(flows);
    const runId = await onResolveSession();
    const answer = Promise.withResolvers<void>();
    const answers = vi
      .spyOn(flows, "lanesMerged")
      .mockImplementationOnce(async (input) => {
        await answer.promise;
        await lanesMerged(input);
      });
    replyEnds("Done.\n\n<verdikt-step-done/>");
    await vi.waitFor(() => {
      expect(answers).toHaveBeenCalledTimes(1);
    });

    prompted();
    await vi.waitFor(async () => {
      expect((await storedRun(runId)).stepAt(RESOLVE_SEQ)?.status).toBe(
        "running",
      );
    });
    answer.resolve();
    (await taskFiles()).set("app.ts", "both\n");
    replyEnds();

    await vi.waitFor(async () => {
      expect((await storedRun(runId)).currentStep()?.stepId).toBe("ship");
    });
    expect(checks).toHaveLength(2);
  });

  it("interrupts a resolve session that was never created, and Retry opens one", async () => {
    const runId = await onResolveSession();
    const sessions = bed.module.get(SessionService);
    const lost = (await storedRun(runId)).stepAt(RESOLVE_SEQ)?.sessionId;
    const titleOf = sessions.titleOf.bind(sessions);
    vi.spyOn(sessions, "titleOf").mockImplementation((id) =>
      id === lost ? Promise.resolve(null) : titleOf(id),
    );

    await bed.module.get(FlowRunRecoveryService).recovered(runId);

    const interrupted = await storedRun(runId);
    expect(interrupted.status).toBe("interrupted");
    expect(interrupted.stepAt(RESOLVE_SEQ)?.sessionId).toBeNull();
    await flows.rerunStep({ runId, seq: RESOLVE_SEQ });
    const again = (await storedRun(runId)).stepAt(RESOLVE_SEQ)?.sessionId;
    await expect(sessions.titleOf(again ?? "")).resolves.not.toBeNull();
  });

  it("opens a new resolve session on Retry of an interrupted one", async () => {
    const runId = await onResolveSession();
    const sessions = bed.module.get(SessionService);
    const before = (await storedRun(runId)).stepAt(RESOLVE_SEQ)?.sessionId;
    vi.spyOn(sessions, "isLive").mockReturnValue(false);
    await bed.module.get(FlowRunRecoveryService).recovered(runId);
    expect((await storedRun(runId)).status).toBe("interrupted");

    await flows.rerunStep({ runId, seq: RESOLVE_SEQ });

    const run = await storedRun(runId);
    const again = run.stepAt(RESOLVE_SEQ)?.sessionId ?? null;
    expect(run.status).toBe("running");
    expect(again).not.toBeNull();
    expect(again).not.toBe(before);
    await expect(sessions.titleOf(again ?? "")).resolves.not.toBeNull();
  });

  it("turns off the resolve session of a step the engine stopped, which a prompt in it opens again", async () => {
    const runId = await onResolveSession();
    const sessions = bed.module.get(SessionService);
    const sessionId =
      (await storedRun(runId)).stepAt(RESOLVE_SEQ)?.sessionId ?? "";
    vi.spyOn(sessions, "isLive").mockReturnValue(true);
    const turned = vi
      .spyOn(sessions, "turn")
      .mockResolvedValue({ taskId: TASK_ID, gone: true });

    await bed.module.get(FlowStepFailureService).stopped({
      runId,
      seq: RESOLVE_SEQ,
      reason: "The engine could not go on.",
      err: null,
    });

    expect((await storedRun(runId)).status).toBe("waiting");
    expect(turned).toHaveBeenCalledWith(sessionId, "off");

    await flows.workStarted(sessionId, RESOLVE_SEQ);

    const run = await storedRun(runId);
    expect(run.status).toBe("running");
    expect(run.stepAt(RESOLVE_SEQ)).toMatchObject({
      status: "running",
      sessionId,
      failure: null,
    });
  });

  it("checks the files at each end of the reply of a resolve session, markers left the first time", async () => {
    const runId = await onResolveSession();
    replyEnds();
    await vi.waitFor(async () => {
      expect((await storedRun(runId)).status).toBe("waiting");
    });

    prompted();
    await vi.waitFor(async () => {
      expect((await storedRun(runId)).status).toBe("running");
    });
    (await taskFiles()).set("app.ts", "both\n");
    replyEnds();

    await vi.waitFor(() => {
      expect(checks).toHaveLength(2);
    });
    await vi.waitFor(async () => {
      expect((await storedRun(runId)).currentStep()?.stepId).toBe("ship");
    });
  });

  async function resolveEnds(runId: string): Promise<void> {
    replyEnds();
    await vi.waitFor(async () => {
      expect((await storedRun(runId)).status).toBe("waiting");
    });
  }

  it.each<[string, (runId: string) => Promise<void>]>([
    ["left markers", resolveEnds],
    [
      "stopped on an error",
      (runId) =>
        bed.module.get(FlowStepFailureService).failed({
          runId,
          seq: RESOLVE_SEQ,
          reason: "The agent stopped.",
          err: null,
        }),
    ],
    [
      "was cut off by a restart of the app",
      async (runId) => {
        vi.spyOn(bed.module.get(SessionService), "isLive").mockReturnValue(
          false,
        );
        await bed.module.get(FlowRunRecoveryService).recovered(runId);
      },
    ],
    [
      "was checked by a git that failed",
      async (runId) => {
        vi.spyOn(bed.module.get(GitService), "treeFile").mockRejectedValueOnce(
          new Error("git went away"),
        );
        await resolveEnds(runId);
      },
    ],
  ])(
    "refuses to skip a conflict whose resolve session %s, and leaves the part out with no marker left",
    async (_, stopped) => {
      const runId = await onResolveSession();
      await stopped(runId);
      const control = bed.module.get(FlowRunControlService);
      const before = await storedRun(runId);
      expect(["waiting", "interrupted"]).toContain(before.status);
      expect((await taskFiles()).get("app.ts")).toContain("<<<<<<<");

      await expect(
        control.skip({ runId, seq: RESOLVE_SEQ }),
      ).rejects.toMatchObject({ code: "FLOW.STEP_IN_CONFLICT" });

      expect((await storedRun(runId)).version).toBe(before.version);
      const { conflict } = (await flows.runStep({ runId, seq: RESOLVE_SEQ }))
        ?.run ?? { conflict: null };
      expect(conflict).toStrictEqual({
        seq: MERGE_SEQ,
        lane: "web",
        leavable: true,
      });
      await expect(
        control.leaveLaneOut({ runId, seq: MERGE_SEQ, lane: "web" }),
      ).resolves.toBe(true);
      await vi.waitFor(async () => {
        expect((await storedRun(runId)).currentStep()?.stepId).toBe("ship");
      });
      expect((await taskFiles()).get("app.ts")).not.toContain("<<<<<<<");
    },
  );
});
