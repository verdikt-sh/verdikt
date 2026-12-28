import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import type { CostStep } from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import {
  COST_DIMENSIONS,
  type CostDimension,
  type CostReport,
  type CostReportAsk,
  type CostReportSpace,
} from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import { GetCostReportQuery } from "@repo/core/modules/cost/queries/get-cost-report/get-cost-report.query";
import { ListCostChoicesQuery } from "@repo/core/modules/cost/queries/list-cost-choices/list-cost-choices.query";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import {
  openCostGap,
  saveCosts,
  startCostSession,
} from "@repo/core/test-utils/cost-testing";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import {
  hideLabel,
  labelTask,
  renameLabel,
  undoLabelNames,
} from "@repo/core/test-utils/label-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DECEMBER = {
  from: "2026-11-30T23:00:00.000Z",
  to: "2026-12-31T23:00:00.000Z",
};
const NOVEMBER = { from: "2026-10-31T23:00:00.000Z", to: DECEMBER.from };
const IN_NOVEMBER = new Date("2026-11-10T10:00:00.000Z");
const MINE: CostReportSpace = { kind: "mine" };
const ORG = "0190a4c0-0000-7000-8000-00000000aaaa";
const ME = "0190a4c0-0000-7000-8000-00000000bbbb";
const ONE = documentTaskId(1);
const TWO = documentTaskId(2);
const GONE = documentTaskId(9);

const GAP = {
  taskId: TWO,
  sessionId: "alone",
  reason: "read-failed",
} as const;

function sumOf(amounts: readonly (number | null)[]): number {
  return amounts.reduce<number>((sum, usd) => sum + (usd ?? 0), 0);
}

function step(attempt: number, name = "analyse"): CostStep {
  return {
    runId: "run",
    seq: 1,
    attempt,
    flow: "client-report",
    flowPersonal: false,
    name,
  };
}

describe("the cost report", () => {
  let bed: DocumentBed;

  beforeEach(async () => {
    bed = await bootDocuments({
      imports: [...soloServerModules(), CoreCostModule],
    });
    bed.clock.set(new Date("2026-12-26T08:00:00.000Z"));
    await bed.createTask({ index: 1, title: "Task 1", orgId: null });
    await bed.createTask({ index: 2, title: "Task 2", orgId: null });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function report(ask: Partial<CostReportAsk> = {}): Promise<CostReport> {
    return bed.queries.execute(
      new GetCostReportQuery({
        space: MINE,
        timeZone: "Europe/Paris",
        range: DECEMBER,
        previous: null,
        by: "task",
        thenBy: null,
        filters: [],
        ...ask,
      }),
    );
  }

  async function amounts(
    by: CostDimension,
    ask: Partial<CostReportAsk> = {},
  ): Promise<Record<string, number | null>> {
    const { rows } = await report({ ...ask, by });
    return Object.fromEntries(
      rows.map(({ name, amount }) => [name, amount.usd]),
    );
  }

  async function total(
    ask: Partial<CostReportAsk> = {},
  ): Promise<number | null> {
    return (await report(ask)).total.usd;
  }

  async function offered(space: CostReportSpace): Promise<CostDimension[]> {
    const { dimensions } = await bed.queries.execute(
      new ListCostChoicesQuery({ space, timeZone: "UTC", range: DECEMBER }),
    );
    return dimensions.map(({ by }) => by);
  }

  async function saveWork(): Promise<void> {
    const review = { name: "review", personal: false };
    await saveCosts(bed.module, [
      {
        id: "first",
        usd: 1,
        at: new Date("2026-12-09T10:00:00.000Z"),
        place: { taskId: ONE, sessionId: "one", step: step(0), skill: review },
      },
      {
        id: "again",
        usd: 2,
        at: new Date("2026-12-09T23:30:00.000Z"),
        place: { taskId: ONE, sessionId: "two", step: step(1), skill: review },
      },
      {
        id: "alone",
        usd: 4,
        at: new Date("2026-12-20T10:00:00.000Z"),
        place: {
          taskId: TWO,
          sessionId: "alone",
          agent: "codex",
          model: "gpt-5.6",
        },
      },
      {
        id: "gone",
        usd: 8,
        at: new Date("2026-12-20T10:20:00.000Z"),
        place: { taskId: GONE, sessionId: "gone" },
      },
      {
        id: "before",
        usd: 16,
        at: IN_NOVEMBER,
        place: { taskId: ONE, sessionId: "old" },
      },
    ]);
  }

  function kept(
    by: CostDimension,
    ...values: (string | null)[]
  ): Promise<number | null> {
    return total({ filters: [{ by, in: values }] });
  }

  it("counts a task with two labels once in each grouping, and what has none apart", async () => {
    await saveWork();
    const whole = await report();
    await labelTask(bed, { taskId: ONE, texts: ["client=Acme", "internal"] });
    await labelTask(bed, { taskId: TWO, texts: ["client=acme"] });

    await expect(amounts("label:client")).resolves.toEqual({
      acme: 7,
      "Without client": 8,
    });
    await expect(amounts("label:internal")).resolves.toEqual({
      internal: 3,
      "Without internal": 12,
    });
    const { rows, total: labelled } = await report({
      by: "agent",
      thenBy: "label:client",
    });
    expect(rows.map(({ top }) => top)).toEqual([
      { name: "acme", usd: 3 },
      { name: "acme", usd: 4 },
    ]);
    expect(labelled).toEqual(whole.total);
  });

  it("offers each agent as a filter, and keeps the total of the one chosen", async () => {
    await saveWork();

    await expect(offered(MINE)).resolves.toContain("agent");
    await expect(kept("agent", "codex")).resolves.toBe(4);
    await expect(kept("agent", "claude")).resolves.toBe(11);
  });

  it("keeps the total of a label, and what is without it", async () => {
    await saveWork();
    await labelTask(bed, { taskId: ONE, texts: ["client=Acme", "internal"] });

    await expect(kept("label:client", "acme")).resolves.toBe(3);
    await expect(kept("label:client", null)).resolves.toBe(12);
    await expect(kept("label:internal", "")).resolves.toBe(3);
    const { rows } = await report({ by: "label:client" });
    expect(rows.map(({ key, only }) => [key, only.in])).toEqual([
      ["acme", ["acme"]],
      [null, [null]],
    ]);
  });

  it("follows a label renamed in the filters and the groupings, until it is undone", async () => {
    await saveWork();
    await labelTask(bed, { taskId: ONE, texts: ["client=Acme", "internal"] });
    const ask = {
      by: "label:internal",
      thenBy: "label:client",
      filters: [{ by: "label:client", in: ["acme"] }],
    } as const;

    const undo = await renameLabel(bed, ["client=Acme", "client=Nova"]);
    await renameLabel(bed, ["internal", "in-house"]);

    await expect(report(ask)).resolves.toMatchObject({
      total: { usd: 3 },
      by: "label:in-house",
      thenBy: "label:client",
      filters: [{ by: "label:client", in: ["nova"] }],
      rows: [{ key: "", name: "in-house", top: { name: "Nova", usd: 3 } }],
    });
    await expect(amounts("label:client")).resolves.toEqual({
      Nova: 3,
      "Without client": 12,
    });

    await undoLabelNames(bed, undo);
    await expect(report(ask)).resolves.toMatchObject({
      total: { usd: 3 },
      filters: [{ by: "label:client", in: ["acme"] }],
    });
  });

  it("adds up what a rename merged, and forgets a label removed everywhere", async () => {
    await saveWork();
    await labelTask(bed, { taskId: ONE, texts: ["client=Acme"] });
    await labelTask(bed, { taskId: TWO, texts: ["client=Nova"] });
    await renameLabel(bed, ["client=Acme", "client=Nova"]);
    await expect(amounts("label:client")).resolves.toEqual({
      Nova: 7,
      "Without client": 8,
    });

    await hideLabel(bed, "client=Nova");
    await expect(amounts("label:client")).resolves.toEqual({
      "Without client": 15,
    });
  });

  it("offers the labels of the period to group and filter by", async () => {
    await saveWork();
    await labelTask(bed, { taskId: ONE, texts: ["client=Acme", "internal"] });

    const { dimensions } = await bed.queries.execute(
      new ListCostChoicesQuery({
        space: MINE,
        timeZone: "UTC",
        range: DECEMBER,
      }),
    );
    expect(dimensions.slice(-2)).toEqual([
      {
        by: "label:client",
        values: [
          { key: "acme", name: "Acme", detail: null },
          { key: null, name: "Without client", detail: null },
        ],
      },
      {
        by: "label:internal",
        values: [
          { key: "", name: "internal", detail: null },
          { key: null, name: "Without internal", detail: null },
        ],
      },
    ]);
  });

  it.each<[CostDimension, Record<string, number>]>([
    ["task", { "Task 1": 3, "Task 2": 4, "Deleted task": 8 }],
    ["flow", { "/client-report": 3, "No flow": 12 }],
    ["step", { analyse: 3, "No step": 12 }],
    ["skill", { review: 3, "No skill": 12 }],
    ["model", { "Opus 5.6": 11, "GPT-5.6": 4 }],
    ["agent", { Claude: 11, Codex: 4 }],
    ["member", { You: 15 }],
    ["organisation", { Personal: 15 }],
    ["day", { "Wed 9 Dec": 1, "Thu 10 Dec": 2, "Sun 20 Dec": 12 }],
    ["week", { "Week of 7 Dec": 3, "Week of 14 Dec": 12 }],
    ["month", { "December 2026": 15 }],
  ])("adds the costs up by %s", async (by, expected) => {
    await saveWork();

    await expect(amounts(by)).resolves.toEqual(expected);
  });

  it("puts the tasks of one repository together", async () => {
    await saveWork();
    const { rows } = await report({ by: "repository" });

    expect(rows.map(({ amount }) => amount.usd)).toEqual([7, 8]);
    expect(rows.at(-1)).toMatchObject({ key: null, name: "No repository" });
  });

  it("keeps its total and its bars whatever the grouping", async () => {
    await saveWork();
    await openCostGap(bed.module, GAP);
    const whole = await report();
    expect(whole.total.usd).toBe(15);

    for (const by of COST_DIMENSIONS) {
      const read = await report({ by, thenBy: "model" });
      expect([by, read.total]).toEqual([by, whole.total]);
      expect(sumOf(read.rows.map(({ amount }) => amount.usd))).toBe(15);
      expect(read.bars).toEqual(whole.bars);
    }
  });

  it("gives the amount of a row again when only that row is kept", async () => {
    await saveWork();
    await openCostGap(bed.module, GAP);

    for (const by of COST_DIMENSIONS.filter((one) => one !== "work")) {
      const { rows } = await report({ by });
      for (const { only, amount } of rows) {
        const alone = await report({ filters: [only] });
        expect([only, alone.total]).toEqual([only, amount]);
        expect(sumOf(alone.bars.map(({ usd }) => usd))).toBe(amount.usd ?? 0);
      }
    }
  });

  it("shows both attempts of a step played twice, each on its own", async () => {
    await saveWork();
    const { rows } = await report({
      by: "work",
      filters: [{ by: "task", in: [ONE] }],
    });

    expect(rows).toMatchObject([
      { name: "analyse", detail: "Attempt 2", amount: { usd: 2 } },
      { name: "analyse", detail: null, amount: { usd: 1 } },
    ]);
    expect(rows[0]).toMatchObject({
      only: { by: "step", in: ["analyse"] },
      target: { taskId: ONE, sessionId: null, runId: "run", seq: 1 },
    });
  });

  it("puts a reply in the day of the reader, not in the UTC day", async () => {
    await saveCosts(bed.module, [
      { id: "a", usd: 1, at: new Date("2026-11-30T22:59:59.000Z") },
      { id: "b", usd: 2, at: new Date("2026-11-30T23:00:00.000Z") },
    ]);
    const { total: amount, bars, barSize } = await report();

    expect(amount.usd).toBe(2);
    expect(barSize).toBe("day");
    expect(bars).toHaveLength(26);
    expect(bars[0]).toEqual({ at: DECEMBER.from, usd: 2 });
    await expect(amounts("day")).resolves.toEqual({ "Tue 1 Dec": 2 });
  });

  it("shows the twenty-five hours of the day the clocks go back", async () => {
    await saveCosts(bed.module, [
      { id: "a", usd: 1, at: new Date("2026-10-25T00:30:00.000Z") },
      { id: "b", usd: 2, at: new Date("2026-10-25T01:30:00.000Z") },
    ]);
    const range = {
      from: "2026-10-24T22:00:00.000Z",
      to: "2026-10-25T23:00:00.000Z",
    };
    const { bars, barSize } = await report({ range });

    expect(barSize).toBe("hour");
    expect(bars).toHaveLength(25);
    expect(bars.filter(({ usd }) => usd > 0)).toEqual([
      { at: "2026-10-25T00:00:00.000Z", usd: 1 },
      { at: "2026-10-25T01:00:00.000Z", usd: 2 },
    ]);
    await expect(amounts("day", { range })).resolves.toEqual({
      "Sun 25 Oct": 3,
    });
  });

  it("compares with the period before, for what is not of one period only", async () => {
    await saveWork();
    const previous = NOVEMBER;
    const read = await report({ previous, by: "model" });

    expect([read.total.usd, read.previous?.usd]).toEqual([15, 16]);
    expect(
      read.rows.map(({ name, previous: before }) => [name, before?.usd]),
    ).toEqual([
      ["Opus 5.6", 16],
      ["GPT-5.6", 0],
    ]);
    const days = await report({ previous, by: "day" });
    expect(days.rows.map((row) => row.previous)).toEqual([null, null, null]);
    expect((await report()).previous).toBeNull();
  });

  it("keeps a model used in the period before only, and not a task", async () => {
    await saveCosts(bed.module, [
      { id: "a", usd: 1, at: IN_NOVEMBER, place: { taskId: ONE } },
    ]);

    const byModel = await report({ previous: NOVEMBER, by: "model" });
    expect(byModel.rows).toMatchObject([
      { name: "Opus 5.6", amount: { usd: 0 }, previous: { usd: 1 } },
    ]);
    const byTask = await report({ previous: NOVEMBER, by: "task" });
    expect(byTask.rows).toEqual([]);
    expect(byTask.previous?.usd).toBe(1);
  });

  it("tells what each row spent most on", async () => {
    await saveWork();
    const { rows } = await report({ by: "agent", thenBy: "task" });

    expect(rows.map(({ name, top }) => [name, top])).toEqual([
      ["Claude", { name: "Deleted task", usd: 8 }],
      ["Codex", { name: "Task 2", usd: 4 }],
    ]);
  });

  it("keeps what passes every filter, without a value included", async () => {
    await saveWork();

    await expect(
      total({
        filters: [
          { by: "agent", in: ["claude"] },
          { by: "flow", in: [null] },
        ],
      }),
    ).resolves.toBe(8);
    await expect(
      total({ filters: [{ by: "week", in: ["2026-12-07"] }] }),
    ).resolves.toBe(3);
  });

  it("says when each task was worked on, to the second", async () => {
    await saveWork();
    const { rows } = await report({ filters: [{ by: "task", in: [ONE] }] });

    expect(rows).toMatchObject([
      {
        startedAt: "2026-12-09T10:00:00.000Z",
        lastActivityAt: "2026-12-09T23:30:00.000Z",
      },
    ]);
    await saveCosts(bed.module, [
      {
        id: "later",
        usd: 1,
        at: new Date("2026-12-10T08:07:41.000Z"),
        place: { taskId: ONE, sessionId: "two", step: step(1) },
      },
    ]);
    const later = await report({
      by: "work",
      filters: [{ by: "day", in: ["2026-12-10"] }],
    });
    expect(later.rows.map(({ lastActivityAt }) => lastActivityAt)).toContain(
      "2026-12-10T08:07:41.000Z",
    );
  });

  it("says what has no price, and counts each session it misses once", async () => {
    const model = "claude-preview-7";
    await saveCosts(bed.module, [
      { id: "a", usd: 1, place: { taskId: ONE, sessionId: "partly" } },
      {
        id: "b",
        usd: null,
        place: { taskId: ONE, sessionId: "partly", model },
      },
      { id: "c", usd: null, place: { taskId: TWO, sessionId: "all", model } },
    ]);
    await openCostGap(bed.module, {
      taskId: ONE,
      sessionId: "partly",
      reason: "format-unknown",
    });
    const read = await report();

    expect(read.total.usd).toBe(1);
    expect(read.total.notKnown.map(({ reason }) => reason).toSorted()).toEqual([
      "format-unknown",
      "no-price",
      "no-price",
    ]);
    expect(read.uncounted).toEqual({ sessions: 2, partly: 1 });
    expect(
      read.rows.find(({ name }) => name === "Task 2")?.amount.usd,
    ).toBeNull();
  });

  it("says what is missing of a session that began before the period, from its first day", async () => {
    await openCostGap(bed.module, {
      ...GAP,
      from: new Date("2026-11-29T10:00:00.000Z"),
      to: new Date("2027-01-04T10:00:00.000Z"),
    });

    const read = await report({ previous: NOVEMBER });
    expect(read.total.usd).toBeNull();
    expect(read.previous?.usd).toBeNull();
    expect(read.uncounted).toEqual({ sessions: 1, partly: 0 });
    expect(read.rows).toMatchObject([
      {
        name: "Task 2",
        startedAt: DECEMBER.from,
        lastActivityAt: "2026-12-31T22:59:59.999Z",
      },
    ]);
    await expect(amounts("day")).resolves.toEqual({ "Tue 1 Dec": null });
  });

  it("leaves out what was missing only before or after the period", async () => {
    await openCostGap(bed.module, {
      ...GAP,
      from: IN_NOVEMBER,
      to: new Date("2026-11-30T22:59:59.999Z"),
    });
    await openCostGap(bed.module, {
      ...GAP,
      sessionId: "after",
      from: new Date(DECEMBER.to),
      to: new Date(DECEMBER.to),
    });

    expect((await report()).uncounted.sessions).toBe(0);
  });

  it("names a session by its title, or by its step, or by its task", async () => {
    await startCostSession(bed.module, {
      id: "titled",
      taskId: ONE,
      conversationId: "conversation",
      conversationFile: null,
      startedAt: IN_NOVEMBER,
    });
    await saveCosts(bed.module, [
      { id: "a", usd: 3, place: { taskId: ONE, sessionId: "titled" } },
      {
        id: "b",
        usd: 2,
        place: { taskId: ONE, sessionId: "played", step: step(0) },
      },
      { id: "c", usd: 1, place: { taskId: TWO, sessionId: "bare" } },
    ]);

    const { rows } = await report({ by: "session" });
    expect(
      rows.map(({ key, name, detail, amount }) => [
        key,
        name,
        detail,
        amount.usd,
      ]),
    ).toEqual([
      ["titled", "Fix the login", "Task 1", 3],
      ["played", "analyse", "Task 1", 2],
      ["bare", "Task 2", "Task 2", 1],
    ]);
  });

  it("puts the edits of flows and tools in one row, which opens nothing", async () => {
    await saveWork();
    vi.spyOn(bed.module.get(FlowService), "conversations").mockResolvedValue({
      taskIds: new Set([GONE]),
      tools: [{ taskId: ONE, toolName: "videos" } as never],
      flows: [
        {
          taskId: GONE,
          sessionId: "gone",
          flowId: "flow",
          flowName: "ship",
          level: { kind: "personal" },
          path: "/flows/ship.md",
          request: "Ask before the merge",
          purpose: "edit",
          written: true,
          startedAt: IN_NOVEMBER,
        } as never,
      ],
    });

    const { rows } = await report();
    expect(rows[0]).toMatchObject({
      key: "flow-edits",
      name: "Flow and tool edits",
      detail: null,
      target: null,
    });
  });

  it("opens a task of this device, and nothing for one that is deleted", async () => {
    await saveWork();
    const { rows } = await report();

    expect(rows.map(({ name, target }) => [name, target?.opens])).toEqual([
      ["Deleted task", undefined],
      ["Task 2", "own"],
      ["Task 1", "own"],
    ]);
  });

  it("opens a colleague's task on the board, and one of this device put away as archived", async () => {
    await saveWork();
    const facts = { orgId: ORG, owner: ME, title: "Theirs", repoName: null };
    vi.spyOn(bed.module.get(TeamService), "factsOf").mockResolvedValue(
      new Map([[GONE, facts]]),
    );
    vi.spyOn(bed.module.get(TaskService), "factsOf").mockResolvedValue(
      new Map([
        [
          ONE,
          {
            ...facts,
            title: "Put away",
            repoName: "platform",
            mine: true,
            listed: false,
          },
        ],
      ]),
    );
    const { rows } = await report();

    expect(
      Object.fromEntries(rows.map(({ name, target }) => [name, target?.opens])),
    ).toEqual({
      Theirs: "board",
      "Put away": "archived",
      "Deleted task": undefined,
    });
  });

  it("reads the costs of one organisation there, and of all of them in Personal", async () => {
    await bed.module
      .get(PreferenceService)
      .attachOrganisation({ orgId: ORG, owner: ME });
    await saveCosts(bed.module, [
      { id: "a", usd: 1, place: { taskId: ONE } },
      {
        id: "b",
        usd: 2,
        place: { owner: { orgId: ORG, memberId: ME }, taskId: TWO },
      },
      {
        id: "c",
        usd: 4,
        place: { owner: { orgId: ORG, memberId: "member-grace" } },
      },
    ]);
    const there: CostReportSpace = { kind: "organisation", orgId: ORG };

    await expect(total({ space: there })).resolves.toBe(2);
    await expect(
      total({ space: { kind: "organisation", orgId: GONE } }),
    ).resolves.toBe(0);
    await expect(amounts("organisation")).resolves.toEqual({
      "An organization": 2,
      Personal: 1,
    });
    await expect(offered(MINE)).resolves.toContain("organisation");
    await expect(offered(there)).resolves.not.toContain("organisation");
  });

  it("offers the values of each dimension in the period, the one without a value last", async () => {
    await saveWork();
    const { dimensions } = await bed.queries.execute(
      new ListCostChoicesQuery({
        space: MINE,
        timeZone: "UTC",
        range: DECEMBER,
      }),
    );

    expect(dimensions.find(({ by }) => by === "flow")?.values).toEqual([
      { key: "client-report", name: "/client-report", detail: null },
      { key: null, name: "No flow", detail: null },
    ]);
    expect(
      dimensions
        .find(({ by }) => by === "session")
        ?.values.map(({ key }) => key)
        .toSorted(),
    ).toEqual(["alone", "gone", "one", "two"]);
  });

  it("starts at the first cost when the period has no start", async () => {
    await saveWork();
    const {
      bars,
      barSize,
      total: amount,
    } = await report({
      range: { from: null, to: DECEMBER.to },
    });

    expect(amount.usd).toBe(31);
    expect(barSize).toBe("day");
    expect(bars[0]).toEqual({ at: "2026-11-09T23:00:00.000Z", usd: 16 });
  });
});
