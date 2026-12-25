import type { AbAgainView, RunAgainView } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  abSummaryOf,
  addedRows,
  againNoteOf,
  againSummaryOf,
  budgetSummaryOf,
  budgetTextOf,
  cellOf,
  checkedVariantsOf,
  launchLabelOf,
  keptRowsOf,
  listedRowsOf,
  listValueOf,
  newVariantOf,
  toggledRows,
  variantColumnsOf,
  variantRowsOf,
} from "~/lib/run-again";

const CAREFUL = {
  value: { label: "careful", model: "opus" },
  label: "careful",
  ran: true,
};

const FAST = {
  value: { label: "fast", skill: "plan-fast" },
  label: "fast",
  ran: false,
};

const AB: AbAgainView = {
  stepId: "plan",
  input: "{{ variants }}",
  starts: ["research", "plan"],
  goal: "add billing",
  variants: [CAREFUL, FAST],
};

function view(rows: RunAgainView["rows"]): RunAgainView {
  return {
    runId: "r1",
    taskId: "t1",
    flowId: "project:/code:ship",
    flowName: "ship",
    number: 2,
    from: "base",
    level: "project",
    source: null,
    commitBefore: "a1b2c3d",
    commitAfter: "a1b2c3d",
    refused: null,
    rows,
    flowGone: false,
    unchanged: false,
    ab: null,
  };
}

describe("run again with the modified flow", () => {
  it("says what the next run keeps and that the earlier one stays", () => {
    expect(
      againSummaryOf(
        view([
          { stepId: "research", kept: true, reason: "unchanged" },
          { stepId: "ship", kept: false, reason: "changed" },
        ]),
        1,
      ),
    ).toBe(
      "Run 2 keeps 1 step of run 1 and runs again from the first changed step, with today's flow frozen for it. Run 1 stays as it was.",
    );
    expect(
      againSummaryOf(
        view([{ stepId: "ship", kept: false, reason: "changed" }]),
        1,
      ),
    ).toMatch(/^Run 2 starts from the first step/);
  });

  it("gives each reason a note that names the earlier run", () => {
    expect(againNoteOf("unchanged", 3)).toBe(
      "unchanged, keeps its run 3 result",
    );
    expect(againNoteOf("unfinished", 3)).toBe("did not succeed in run 3");
    expect(againNoteOf("after", 3)).toBe("comes after a step that runs again");
  });
});

describe("run another A/B", () => {
  it("checks the variants that never ran, and lays the items out by their keys", () => {
    const rows = variantRowsOf(AB);

    expect(rows.map(({ checked }) => checked)).toEqual([false, true]);
    expect(variantColumnsOf(AB.variants)).toEqual(["label", "model", "skill"]);
    expect(cellOf(FAST.value, "model")).toBe("");
    expect(
      variantColumnsOf([{ value: "auth", label: "auth", ran: true }]),
    ).toEqual(["value"]);
    expect(checkedVariantsOf(rows)).toEqual([
      { value: CAREFUL.value, checked: false },
      { value: FAST.value, checked: true },
    ]);
  });

  it("shapes an added variant as the items already listed", () => {
    expect(newVariantOf(["value"], { value: "billing" })).toBe("billing");
    expect(newVariantOf(["label", "model"], { label: "bold" })).toEqual({
      label: "bold",
      model: "",
    });
  });

  it("unchecks a variant and adds a new one checked, shaped as the items already listed", () => {
    const rows = addedRows(toggledRows(variantRowsOf(AB), 1), {
      columns: ["label", "model", "skill"],
      cells: { label: "bold", model: "haiku" },
      budget: null,
    });

    expect(rows.map(({ label, checked }) => ({ label, checked }))).toEqual([
      { label: "careful", checked: false },
      { label: "fast", checked: false },
      { label: "bold haiku", checked: true },
    ]);
    expect(rows.at(-1)?.value).toEqual({
      label: "bold",
      model: "haiku",
      skill: "",
    });
  });

  it("checks every listed item of a launch and writes only the checked ones, as a JSON list", () => {
    const rows = listedRowsOf([
      { value: "careful", label: "careful", budget: null },
      {
        value: { label: "terse", model: "haiku" },
        label: "terse",
        budget: null,
      },
      { value: "deep", label: "deep", budget: null },
    ]);

    expect(rows.every(({ checked }) => checked)).toBe(true);
    expect(listValueOf(toggledRows(rows, 2))).toBe(
      '["careful",{"label":"terse","model":"haiku"}]',
    );
    expect(listValueOf(toggledRows(toggledRows(rows, 0), 1))).toBe('["deep"]');
  });

  it("writes a declared budget in minutes and tokens, and nothing without one", () => {
    expect(budgetTextOf({ minutes: 30, tokens: 400_000 })).toBe(
      "30 min, 400k tokens",
    );
    expect(budgetTextOf({ minutes: 5, tokens: null })).toBe("5 min");
    expect(budgetTextOf({ minutes: null, tokens: 1_500_000 })).toBe(
      "1.5m tokens",
    );
    expect(budgetTextOf(null)).toBeNull();
  });

  it("says the budget once in the header when every variant shares it, in a column otherwise", () => {
    const step = { minutes: 30, tokens: 400_000 };
    const shared = listedRowsOf([
      { value: "careful", label: "careful", budget: step },
      { value: "deep", label: "deep", budget: step },
    ]);
    const added = addedRows(shared, {
      columns: ["value"],
      cells: { value: "bold" },
      budget: step,
    });
    const own = listedRowsOf([
      { value: "careful", label: "careful", budget: step },
      { value: "terse", label: "terse", budget: { minutes: 5, tokens: null } },
      { value: "deep", label: "deep", budget: null },
    ]);

    expect(budgetSummaryOf(added)).toEqual({
      each: "each: 30 min, 400k tokens",
      cells: null,
    });
    expect(budgetSummaryOf(own)).toEqual({
      each: null,
      cells: ["30 min, 400k tokens", "5 min", "no budget"],
    });
    expect(budgetSummaryOf(listedRowsOf([]))).toEqual({
      each: null,
      cells: null,
    });
    expect(
      budgetSummaryOf(
        listedRowsOf([{ value: "deep", label: "deep", budget: null }]),
      ),
    ).toEqual({ each: null, cells: null });
  });

  it("counts the checked variants on its button", () => {
    expect(launchLabelOf(1)).toBe("Launch 1 variant");
    expect(launchLabelOf(3)).toBe("Launch 3 variants");
  });

  it("sums up what is kept and new, and warns when the commit or the goal differ", () => {
    const rows = variantRowsOf(AB);
    const base = { rows, earlier: 1, stepId: "plan" };

    expect(abSummaryOf({ ...base, sameCommit: true, sameGoal: true })).toBe(
      "plan runs over 2 variants: 1 kept from run 1, 1 new. Same commit and same goal as run 1.",
    );
    expect(abSummaryOf({ ...base, sameCommit: false, sameGoal: true })).toMatch(
      /Another commit than run 1/,
    );
    expect(abSummaryOf({ ...base, sameCommit: true, sameGoal: false })).toMatch(
      /Another goal than run 1/,
    );
  });
});

describe("keptRowsOf", () => {
  const items = [
    { value: "careful", label: "careful", budget: null },
    { value: "fast", label: "fast", budget: null },
  ];

  it("checks every item of the file while nothing was kept", () => {
    expect(keptRowsOf(items, "")).toEqual(listedRowsOf(items));
  });

  it("comes back with the items checked and the ones typed", () => {
    expect(
      keptRowsOf(items, '["fast","deep"]').map(({ label, checked }) => [
        label,
        checked,
      ]),
    ).toEqual([
      ["careful", false],
      ["fast", true],
      ["deep", true],
    ]);
  });
});
