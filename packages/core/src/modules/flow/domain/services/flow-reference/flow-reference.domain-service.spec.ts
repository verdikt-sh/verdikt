import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { describe, expect, it } from "vitest";

const references = new FlowReferenceDomainService();

const step = (
  id: string,
  more: { args?: string; foreach?: string; chooses?: string } = {},
) => ({
  id,
  args: more.args ?? null,
  foreach: more.foreach ?? null,
  outputs: null,
  answers: null,
  chooses: more.chooses ?? null,
  anyOutput: false,
});

const VARIANTS = {
  try: {
    dir: ".verdikt/runs/r1/try",
    variants: [
      {
        label: "careful",
        status: "success",
        budgetReached: false,
        dir: ".verdikt/runs/r1/try/careful",
        outputs: { plan: "plan.md" },
      },
    ],
  },
};

const VALUES = {
  inputs: [],
  outputs: {},
  round: 0,
  item: null,
  variants: VARIANTS,
};

describe("FlowReferenceDomainService", () => {
  it("shows the inputs a run started with, a secret one masked and an empty one left out", () => {
    const shown = references.shownInputs({
      argument: "",
      argumentSecret: false,
      inputs: [
        { name: "who", value: "Zoe", secret: false, type: "text" },
        { name: "token", value: "xoxb-planted", secret: true, type: "text" },
        { name: "note", value: "", secret: false, type: "text" },
      ],
    });
    expect(shown.map(({ name }) => name)).toEqual(["who", "token"]);
    expect(shown[0]?.value).toBe("Zoe");
    expect(shown[1]?.value).not.toContain("planted");
  });

  it("reads the folder and the variants of an earlier variant step", () => {
    expect(
      references.problem({
        inputs: [],
        steps: [
          step("try", { foreach: "a\nb" }),
          step("pick", { chooses: "try" }),
          step("next", {
            args: "${{ steps.try.dir }} ${{ steps.try.variants }}",
          }),
        ],
      }),
    ).toBeNull();
  });

  it("refuses the folder of a step no choose: step names, and the variants read by a list", () => {
    expect(
      references.problem({
        inputs: [],
        steps: [
          step("try", { foreach: "a\nb" }),
          step("next", { args: "${{ steps.try.dir }}" }),
        ],
      }),
    ).toEqual({
      step: 1,
      written: "${{ steps.try.dir }}",
      reason:
        'Step 2 reads ${{ steps.try.dir }}, but step "try" is not a variant step: only a foreach: step a choose: step names has a dir.',
    });
    expect(
      references.problem({
        inputs: [],
        steps: [
          step("try", { foreach: "a\nb" }),
          step("pick", { chooses: "try" }),
          { ...step("next"), foreach: "${{ steps.try.variants }}" },
        ],
      }),
    ).toEqual({
      step: 2,
      written: "${{ steps.try.variants }}",
      reason:
        "Step 3 reads ${{ steps.try.variants }} in its foreach:, but a list does not read the variants of a step.",
    });
  });

  it("writes the folder in the prompt and gives the variants as data", () => {
    expect(
      references.substituted(
        "look in ${{ steps.try.dir }} at ${{ steps.try.variants }}",
        { ...VALUES, masked: false },
      ),
    ).toEqual({
      text: "look in .verdikt/runs/r1/try at [steps.try.variants]",
      data: [
        {
          step: "try",
          key: "variants",
          value: JSON.stringify(VARIANTS.try.variants),
        },
      ],
    });
  });

  it("inlines the folder and the variants, and reads nothing for a step not played", () => {
    expect(
      references.inlined("${{ steps.try.dir }}|${{ steps.gone.variants }}", {
        values: VALUES,
        secret: () => false,
      }),
    ).toBe(".verdikt/runs/r1/try|");
  });
});
