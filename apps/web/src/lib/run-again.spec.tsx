import type { AbAgainView, RunAgainView } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import { SAME_LABELS } from "~/__tests__/run-again";
import {
  abSummaryOf,
  addedRows,
  againInNewTaskOf,
  againNoteOf,
  budgetSummaryOf,
  budgetTextOf,
  cellOf,
  checkedVariantsOf,
  launchLabelOf,
  keepsSteps,
  keptRowsOf,
  listedRowsOf,
  listValueOf,
  modifiedRefusalOf,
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

const NEW_TASK: RunAgainView["newTask"] = {
  ...SAME_LABELS.newTask,
  inputs: { goal: "add billing", client: "acme" },
};

function view(over: Partial<RunAgainView>): RunAgainView {
  return {
    runId: "r1",
    taskId: "t1",
    flowId: "project:/code:ship",
    flowName: "ship",
    number: 2,
    from: "worktree",
    level: "project",
    source: null,
    commitBefore: "a1b2c3d",
    commitAfter: "a1b2c3d",
    refused: null,
    rows: [],
    flowGone: false,
    unchanged: false,
    changed: true,
    ...SAME_LABELS,
    inWorktree: true,
    code: null,
    ab: null,
    ...over,
  };
}

function againView(): RunAgainView {
  return view({ ab: AB, newTask: NEW_TASK });
}

describe("run again with the modified flow", () => {
  it.each([
    [{}, null],
    [
      { changed: false, unchanged: true },
      "The flow has not changed since this run",
    ],
    [{ changed: false }, "The flow has not changed since this run"],
    [{ unchanged: true }, "This run ended before the steps that changed"],
    [{ unchanged: true, refused: "/ship cannot run" }, null],
    [{ flowGone: true }, null],
  ])("greys %o with %o", (over, reason) => {
    expect(modifiedRefusalOf(view(over))).toBe(reason);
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
  it.each([
    { from: "research", checked: true, keeps: false },
    { from: "plan", checked: true, keeps: true },
    { from: "research", checked: false, keeps: true },
  ])(
    "from $from with the variant that ran checked $checked, keeps results: $keeps",
    ({ from, checked, keeps }) => {
      const rows: RunAgainView["rows"] = [
        { stepId: "research", kept: true, reason: "unchanged" },
      ];
      const variants = [
        { value: CAREFUL.value, checked },
        { value: FAST.value, checked: false },
      ];

      expect(
        keepsSteps(view({ ab: AB, rows }), { from, goal: "", variants }),
      ).toBe(keeps);
    },
  );

  it("takes the checked variants and the goal typed to a new task", () => {
    const { newTask } = againView();
    const ab = {
      from: "plan",
      goal: "add invoices",
      variants: checkedVariantsOf(variantRowsOf(AB)),
    };

    expect(againInNewTaskOf(againView(), null)).toBe(newTask);
    expect(againInNewTaskOf(againView(), ab)).toEqual({
      ...newTask,
      inputs: {
        goal: "add invoices",
        client: "acme",
        [AB.input]: JSON.stringify([FAST.value]),
      },
    });
  });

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
