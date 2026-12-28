import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { CoreAnswers } from "@repo/host/test/core-answers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000f201";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000f201";
const LOST = {
  reason: "history-off",
  sessions: 2,
  taskId: TASK,
  taskTitle: "Fix it",
  agent: "Claude",
  model: null,
};
const AMOUNT = { usd: 12.5, notKnown: [LOST] };
const REPORT = {
  scope: "me",
  serverTooOld: false,
  othersAsOf: null,
  by: "label:client",
  thenBy: "flow",
  filters: [],
  total: AMOUNT,
  previous: null,
  uncounted: { sessions: 2, partly: 0 },
  rows: [
    {
      key: "acme",
      name: "acme",
      detail: null,
      only: { by: "label:client", in: ["acme"] },
      amount: AMOUNT,
      previous: null,
      top: { name: "ship", usd: 0.001 },
      startedAt: null,
      lastActivityAt: null,
      target: null,
    },
  ],
  bars: [],
  barSize: "day",
  countedSince: null,
};
const CHOICES = {
  dimensions: [
    {
      by: "flow",
      values: [
        { key: "project:ship", name: "ship", detail: null },
        { key: null, name: "No flow", detail: null },
      ],
    },
  ],
};

describe("the cost commands", () => {
  let bed: CommandBed;
  let core: CoreAnswers;

  beforeEach(async () => {
    bed = await bootCommands();
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "Fix it" });
    core = new CoreAnswers(bed.services, {
      getCostReport: REPORT,
      listCostChoices: CHOICES,
    });
  });

  afterEach(async () => {
    await bed.close();
  });

  it("prints what the agents cost, by group, and what it could not count", async () => {
    const { exit, out } = await bed.run([
      "cost",
      "report",
      "--by",
      "label:client",
      "--largest",
      "flow",
      "--only",
      "flow=ship",
      "--only",
      "flow=none",
    ]);
    expect(exit).toBe(0);
    expect(out).toContain("Total $12.50, for you.");
    expect(out).toContain("Not counted in 2 sessions");
    expect(out).toMatch(/^acme +\$12\.50 +ship <\$0\.01/mu);
    expect(core.askedOf("getCostReport")).toMatchObject([
      {
        space: { kind: "mine" },
        by: "label:client",
        thenBy: "flow",
        filters: [{ by: "flow", in: ["project:ship", null] }],
      },
    ]);
  });

  it("covers the days asked, the last one whole", async () => {
    await bed.run([
      "cost",
      "report",
      "--from",
      "2026-12-01",
      "--to",
      "2026-12-02",
    ]);
    await bed.run(["cost", "report", "--period", "all"]);
    expect(core.askedOf("getCostReport")).toMatchObject([
      {
        range: {
          from: new Date(2026, 11, 1).toISOString(),
          to: new Date(2026, 11, 3).toISOString(),
        },
      },
      { range: { from: null } },
    ]);
  });

  it.each([
    ["--by", "client"],
    ["--period", "2w"],
    ["--from", "2026-02-31"],
    ["--from", "2026-12-02", "--to", "2026-12-01"],
    ["--from", "2026-12-02", "--period", "7d"],
    ["--only", "flow"],
  ])("refuses %s %s, and says what to write", async (...options) => {
    await expect(
      bed.run(["cost", "report", ...options]),
    ).resolves.toMatchObject({ exit: 2 });
    expect(core.askedOf("getCostReport")).toEqual([]);
  });

  it("lists the values to filter by", async () => {
    const { out } = await bed.run(["cost", "report", "--filters"]);
    expect(out).toMatch(/^flow +ship$/mu);
    expect(out).toMatch(/^flow +none$/mu);
  });

  it("prints the cost of a task by session", async () => {
    core.set("getTaskCost", null);
    await expect(
      bed.run(["cost", "show", "--task", "f201"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'No cost is known for "Fix it".',
    });
    core.set("getTaskCost", {
      total: AMOUNT,
      runs: [],
      steps: [],
      sessions: [{ sessionId: SESSION, amount: { usd: null, notKnown: [] } }],
    });
    const { out } = await bed.run(["cost", "show", "--task", "f201"]);
    expect(out).toContain('"Fix it" cost $12.50.');
    expect(out).toMatch(/^f201 +not known/mu);
  });
});
