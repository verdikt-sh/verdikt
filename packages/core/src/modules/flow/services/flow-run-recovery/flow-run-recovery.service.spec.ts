import { EventBus } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowRunInterruptedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-interrupted.event";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;

const LANES = `steps:
  - skill: implement
  - skill: review
    id: parts
    foreach: |
      api
      web
    workspace: own
  - merge: all
`;

const PARENT = `steps:
  - skill: implement
  - flow: /final
`;

const FINAL = `steps:
  - skill: review
`;

describe("FlowRunRecoveryService", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "lanes", text: LANES },
      { name: "parent", text: PARENT },
      { name: "final", text: FINAL },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function storedRuns(): Promise<FlowRunAggregate[]> {
    const rows = await bed.module
      .get<symbol, FlowDb>(FLOW_DB)
      .selectFrom("flow_run")
      .select("id")
      .orderBy("id")
      .execute();
    const runs = bed.module.get<symbol, FlowRunRepositoryPort>(
      FLOW_RUN_REPOSITORY,
    );
    const found = await Promise.all(rows.map(({ id }) => runs.getById(id)));
    return found.flatMap((run) => (run === null ? [] : [run]));
  }

  async function onSecondStep(prompt: string): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(storedRuns()).resolves.toHaveLength(1);
    });
    await bed.module
      .get(FlowService)
      .next({ sessionId: SESSION_ID, fromStep: 0 });
  }

  function neverCreated(ids: readonly string[]): void {
    const sessions = bed.module.get(SessionService);
    const titleOf = sessions.titleOf.bind(sessions);
    vi.spyOn(sessions, "titleOf").mockImplementation((id) =>
      ids.includes(id) ? Promise.resolve(null) : titleOf(id),
    );
  }

  async function exist(ids: readonly (string | null)[]): Promise<boolean[]> {
    const sessions = bed.module.get(SessionService);
    return Promise.all(
      ids.map(
        async (id) => id !== null && (await sessions.titleOf(id)) !== null,
      ),
    );
  }

  it("interrupts every lane whose session was never created, and Retry gives each a new one", async () => {
    await onSecondStep("/lanes");
    const lanes = await vi.waitFor(async () => {
      const [run] = await storedRuns();
      const ids = (run?.runningLanes() ?? []).flatMap(({ sessionId }) =>
        sessionId === null ? [] : [sessionId],
      );
      expect(await exist(ids)).toEqual([true, true]);
      return { runId: run?.id ?? "", ids };
    });
    neverCreated(lanes.ids);
    const told: FlowRunInterruptedEvent[] = [];
    bed.module.get(EventBus).subscribe((event) => {
      if (event instanceof FlowRunInterruptedEvent) {
        told.push(event);
      }
    });

    await bed.module.get(FlowRunRecoveryService).recovered(lanes.runId);
    await bed.module.get(FlowRunRecoveryService).recovered(lanes.runId);

    expect(told).toMatchObject([
      { props: { runId: lanes.runId, step: "parts", cause: "quit" } },
    ]);

    const [run] = await storedRuns();
    expect(run?.status).toBe("interrupted");
    expect(
      run?.steps
        .filter(({ parentSeq }) => parentSeq === 1)
        .map(({ status, sessionId }) => ({ status, sessionId })),
    ).toEqual([
      { status: "interrupted", sessionId: null },
      { status: "interrupted", sessionId: null },
    ]);

    await bed.module.get(FlowService).rerunStep({ runId: lanes.runId, seq: 1 });

    const [again] = await storedRuns();
    expect(
      await exist(
        (again?.runningLanes() ?? []).map(({ sessionId }) => sessionId),
      ),
    ).toEqual([true, true]);
  });

  it("interrupts every lane when only the last one's session was never created", async () => {
    await onSecondStep("/lanes");
    const { runId, last } = await vi.waitFor(async () => {
      const [run] = await storedRuns();
      const ids = (run?.runningLanes() ?? []).map(({ sessionId }) => sessionId);
      expect(await exist(ids)).toEqual([true, true]);
      return { runId: run?.id ?? "", last: ids.at(-1) ?? "" };
    });
    neverCreated([last]);

    await bed.module.get(FlowRunRecoveryService).recovered(runId);

    const [run] = await storedRuns();
    expect(run?.status).toBe("interrupted");
    expect([2, 3].map((seq) => run?.stepAt(seq)?.status)).toEqual([
      "interrupted",
      "interrupted",
    ]);
  });

  it.each(["archived", "restored with no worktree back yet"])(
    "neither asks nor starts anything of a run whose task is %s",
    async (state) => {
      const requested = vi
        .spyOn(bed.module.get(FlowRunNoticeService), "variantRequested")
        .mockReturnValue(undefined);
      await onSecondStep("/lanes");
      if (state === "archived") {
        await bed.module.get(TaskService).archive(TASK_ID, { documents: null });
      } else {
        bed.module
          .get(FlowService)
          .waitsForTasksWith((taskId) => Promise.resolve(taskId === TASK_ID));
      }
      const [before] = await storedRuns();
      expect(before?.variantRequest()?.kind).toBe("starting");
      requested.mockClear();

      await bed.module.get(FlowRunRecoveryService).recovered(before?.id ?? "");

      const [after] = await storedRuns();
      expect(after?.version).toBe(before?.version);
      expect(requested).not.toHaveBeenCalled();
    },
  );

  it("interrupts a child run whose first session was never created, and Retry gives it one", async () => {
    await onSecondStep("/parent");
    const child = await vi.waitFor(async () => {
      const run = (await storedRuns()).find((one) => one.parent() !== null);
      const sessionId = run?.stepAt(0)?.sessionId ?? null;
      expect(await exist([sessionId])).toEqual([true]);
      return { runId: run?.id ?? "", sessionId: sessionId ?? "" };
    });
    neverCreated([child.sessionId]);

    await bed.module.get(FlowRunRecoveryService).recovered(child.runId);
    const lost = (await storedRuns()).find(({ id }) => id === child.runId);
    expect(lost?.status).toBe("interrupted");
    expect(lost?.stepAt(0)?.sessionId).toBeNull();
    await bed.module.get(FlowService).rerunStep({ runId: child.runId, seq: 0 });

    const run = (await storedRuns()).find(({ id }) => id === child.runId);
    expect(run?.status).toBe("running");
    expect(run?.stepAt(0)?.sessionId).not.toBe(child.sessionId);
    expect(await exist([run?.stepAt(0)?.sessionId ?? null])).toEqual([true]);
  });
});
