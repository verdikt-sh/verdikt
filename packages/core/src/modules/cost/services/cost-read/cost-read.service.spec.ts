import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import type { CostStep } from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import { GetTaskCostQuery } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.query";
import type { GetTaskCostResponseDto } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.response.dto";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { openCostGap, saveCosts } from "@repo/core/test-utils/cost-testing";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { pickUpATask } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = documentTaskId(1);
const THEIR_TASK = documentTaskId(9);
const ORG = "0190a4c0-0000-7000-8000-00000000aaaa";
const ME = "0190a4c0-0000-7000-8000-00000000bbbb";
const COLLEAGUE = "member-grace";

function step(seq: number, attempt: number): CostStep {
  return {
    runId: "run",
    seq,
    attempt,
    flow: "client-report",
    flowPersonal: false,
    name: `step ${String(seq)}`,
  };
}

describe("the cost of a task", () => {
  let bed: DocumentBed;

  beforeEach(async () => {
    bed = await bootDocuments({
      imports: [...soloServerModules(), CoreCostModule],
    });
    await bed.createTask({ index: 1, title: "Fix the login", orgId: null });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function costOf(taskId: string): Promise<GetTaskCostResponseDto> {
    return bed.queries.execute(new GetTaskCostQuery({ taskId }));
  }

  async function pickUpTheirTask(): Promise<void> {
    await bed.module
      .get(PreferenceService)
      .attachOrganisation({ orgId: ORG, owner: ME });
    const repo = await bed.addRepo({ root: "/code/platform" });
    await pickUpATask(bed, { taskId: THEIR_TASK, repoId: repo.id, orgId: ORG });
  }

  it("is nothing before the first reply", async () => {
    await expect(costOf(TASK)).resolves.toEqual({
      total: { usd: 0, notKnown: [] },
      runs: [],
      steps: [],
      sessions: [],
    });
  });

  it("is the sum of its steps, each attempt apart, and of its standalone sessions", async () => {
    await saveCosts(bed.module, [
      {
        id: "a",
        usd: 1,
        place: { taskId: TASK, sessionId: "one", step: step(0, 0) },
      },
      {
        id: "b",
        usd: 2,
        place: { taskId: TASK, sessionId: "two", step: step(0, 1) },
      },
      {
        id: "c",
        usd: 4,
        place: { taskId: TASK, sessionId: "three", step: step(0, 2) },
      },
      {
        id: "d",
        usd: 8,
        place: { taskId: TASK, sessionId: "three", step: step(1, 0) },
      },
      { id: "e", usd: 16, place: { taskId: TASK, sessionId: "alone" } },
      { id: "f", usd: 32, place: { taskId: "another", sessionId: "other" } },
    ]);

    const cost = await costOf(TASK);

    expect(cost?.total).toEqual({ usd: 31, notKnown: [] });
    expect(cost?.runs).toEqual([
      { runId: "run", parent: null, amount: { usd: 15, notKnown: [] } },
    ]);
    expect(
      cost?.steps
        .map(({ seq, attempt, amount }) => [seq, attempt, amount.usd])
        .toSorted(),
    ).toEqual([
      [0, 0, 1],
      [0, 1, 2],
      [0, 2, 4],
      [1, 0, 8],
    ]);
    expect(
      Object.fromEntries(
        cost?.sessions.map(({ sessionId, amount }) => [
          sessionId,
          amount.usd,
        ]) ?? [],
      ),
    ).toEqual({ one: 1, two: 2, three: 12, alone: 16 });
  });

  it("ties each run a step started to the attempt that started it", async () => {
    const first = { runId: "run", seq: 1, attempt: 0 };
    vi.spyOn(bed.module.get(FlowService), "childRunsOf").mockResolvedValue(
      new Map([["child", first]]),
    );
    await saveCosts(bed.module, [
      {
        id: "a",
        usd: 24,
        place: {
          taskId: TASK,
          sessionId: "one",
          step: { ...step(0, 0), runId: "child" },
        },
      },
    ]);

    expect((await costOf(TASK))?.runs).toEqual([
      {
        runId: "child",
        parent: first,
        amount: { usd: 24, notKnown: [] },
      },
    ]);
  });

  it("says what has no price, and never counts it as zero", async () => {
    const model = "claude-preview-7";
    await saveCosts(bed.module, [
      { id: "a", usd: 1, place: { taskId: TASK, sessionId: "known" } },
      {
        id: "b",
        usd: null,
        place: { taskId: TASK, sessionId: "unknown", model },
      },
    ]);
    const notKnown = [
      {
        reason: "no-price",
        sessions: 1,
        taskId: TASK,
        taskTitle: "Fix the login",
        agent: "Claude",
        model: "Preview 7",
      },
    ];

    const cost = await costOf(TASK);

    expect(cost?.total).toEqual({ usd: 1, notKnown });
    expect(cost?.sessions).toContainEqual({
      sessionId: "unknown",
      amount: { usd: null, notKnown },
    });
  });

  it("counts what no session told in the step that session played", async () => {
    vi.spyOn(bed.module.get(FlowService), "costStepsOf").mockResolvedValue(
      new Map([["gone", { ...step(2, 0), skill: null, skillPersonal: false }]]),
    );
    await openCostGap(bed.module, {
      taskId: TASK,
      sessionId: "gone",
      reason: "file-gone",
    });

    const cost = await costOf(TASK);

    const amount = {
      usd: null,
      notKnown: [expect.objectContaining({ reason: "file-gone", sessions: 1 })],
    };
    expect(cost).toEqual({
      total: amount,
      runs: [{ runId: "run", parent: null, amount }],
      steps: [{ runId: "run", seq: 2, attempt: 0, amount }],
      sessions: [{ sessionId: "gone", amount }],
    });
  });

  it("counts my own replies on a task I picked up, and never its member's", async () => {
    await pickUpTheirTask();
    await saveCosts(bed.module, [
      {
        id: "mine",
        usd: 1,
        place: {
          owner: { orgId: ORG, memberId: ME },
          taskId: THEIR_TASK,
          sessionId: "mine",
        },
      },
      {
        id: "theirs",
        usd: 2,
        place: {
          owner: { orgId: ORG, memberId: COLLEAGUE },
          taskId: THEIR_TASK,
          sessionId: "theirs",
        },
      },
    ]);

    const cost = await costOf(THEIR_TASK);

    expect(cost?.total.usd).toBe(1);
    expect(cost?.sessions.map(({ sessionId }) => sessionId)).toEqual(["mine"]);
  });

  it("is not told on a colleague's task I never worked on", async () => {
    await saveCosts(bed.module, [
      {
        id: "theirs",
        usd: 2,
        place: {
          owner: { orgId: ORG, memberId: COLLEAGUE },
          taskId: THEIR_TASK,
        },
      },
    ]);
    await bed.module
      .get(PreferenceService)
      .attachOrganisation({ orgId: ORG, owner: ME });

    await expect(costOf(THEIR_TASK)).resolves.toBeNull();
  });

  it("says that a conversation is only on the server, instead of deleted", async () => {
    vi.spyOn(
      bed.module.get(SessionService).kept,
      "movedAmong",
    ).mockResolvedValue(new Set(["conversation of moved"]));
    for (const sessionId of ["moved", "deleted"]) {
      await openCostGap(bed.module, {
        taskId: TASK,
        sessionId,
        reason: "file-gone",
      });
    }

    const cost = await costOf(TASK);

    expect(
      cost?.sessions.map(({ sessionId, amount }) => [
        sessionId,
        amount.notKnown.map(({ reason }) => reason),
      ]),
    ).toEqual([
      ["moved", ["only-on-server"]],
      ["deleted", ["file-gone"]],
    ]);
  });
});
