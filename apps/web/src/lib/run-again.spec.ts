import type { AbAgainView, RunAgainView } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  abSummaryOf,
  againNoteOf,
  againSummaryOf,
  cellOf,
  checkedVariantsOf,
  launchLabelOf,
  newVariantOf,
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
    flowId: "project:/code:ship",
    flowName: "ship",
    number: 2,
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
