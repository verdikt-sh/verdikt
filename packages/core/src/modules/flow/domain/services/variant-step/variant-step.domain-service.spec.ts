import type { Budget } from "@repo/core/modules/flow/domain/flow/variant.types";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { describe, expect, it } from "vitest";

const variants = new VariantStepDomainService();

interface StepRules {
  keep: "none" | null;
  foreach: string | null;
  budget?: Budget | null;
}

function step(id: string, { keep, foreach, budget = null }: StepRules) {
  return {
    kind: "script" as const,
    id,
    keep,
    state: ["cache/"],
    budget,
    workspace: "shared" as const,
    foreach,
  };
}

function choose(target: string) {
  return { kind: "choose" as const, variants: target };
}

describe("VariantStepDomainService", () => {
  it("names each variant's folder by its label, lowercased, in letters, digits, dots, dashes and underscores", () => {
    expect(
      variants.placesOf({
        key: "r1",
        stepId: "try",
        round: 0,
        labels: ["Careful", "Très rapide!", "v2.final_1"],
      }),
    ).toEqual({
      kind: "places",
      places: [
        {
          key: "r1",
          stepId: "try",
          folder: "try",
          label: "Careful",
          slug: "careful",
        },
        {
          key: "r1",
          stepId: "try",
          folder: "try",
          label: "Très rapide!",
          slug: "tres-rapide",
        },
        {
          key: "r1",
          stepId: "try",
          folder: "try",
          label: "v2.final_1",
          slug: "v2.final_1",
        },
      ],
    });
  });

  it("cuts the folder name of a long label short, ended by a fingerprint that tells two labels with the same start apart", () => {
    const start = "Rewrite the checkout page so that it loads faster ".repeat(
      8,
    );
    const placed = variants.placesOf({
      key: "r1",
      stepId: "try",
      round: 0,
      labels: [`${start}on phones`, `${start}on laptops`],
    });

    const slugs =
      placed.kind === "places" ? placed.places.map(({ slug }) => slug) : [];
    expect(slugs).toHaveLength(2);
    expect(new Set(slugs).size).toBe(2);
    for (const slug of slugs) {
      expect(slug).toMatch(
        /^rewrite-the-checkout-page-so-that-it-loads-faster-r-[0-9a-f]{12}$/u,
      );
    }
    expect(variants.slugOf(`${start}on phones`)).toBe(slugs[0]);
  });

  it("keeps a folder name of 64 characters whole, and never one longer", () => {
    expect(variants.slugOf("a".repeat(64))).toBe("a".repeat(64));
    expect(variants.slugOf("a".repeat(65))).toHaveLength(64);
    expect(variants.slugOf(`${"a".repeat(50)}- ${"b".repeat(40)}`)).toMatch(
      /^a{50}-[0-9a-f]{12}$/u,
    );
  });

  it("gives a step played again a folder of its own, numbered from its second round", () => {
    const placed = variants.placesOf({
      key: "r2",
      stepId: "try",
      round: 1,
      labels: ["a"],
    });

    expect(placed).toEqual({
      kind: "places",
      places: [
        { key: "r2", stepId: "try", folder: "try.2", label: "a", slug: "a" },
      ],
    });
  });

  it("refuses two labels sharing a folder, a label taking the start folder, and a label with no letter or digit", () => {
    expect(
      variants.placesOf({
        key: "r1",
        stepId: "try",
        round: 0,
        labels: ["Fast", "fast!"],
      }),
    ).toEqual({
      kind: "failed",
      reason:
        'Variants "Fast" and "fast!" would share the folder fast/: give them distinct labels.',
    });
    expect(
      variants.placesOf({
        key: "r1",
        stepId: "try",
        round: 0,
        labels: ["Start"],
      }),
    ).toEqual({
      kind: "failed",
      reason:
        'Variant "Start" would take the folder start/, which holds the starting point: rename it.',
    });
    expect(
      variants.placesOf({ key: "r1", stepId: "try", round: 0, labels: ["!!"] }),
    ).toEqual({
      kind: "failed",
      reason: 'Variant "!!" has no letter or digit to name its folder.',
    });
  });

  it("plays from one start the foreach: steps a choose: step names, keeping artifacts unless the step or the flow says otherwise, each variant under the step's budget", () => {
    expect(
      variants.variantStepsOf(
        { keep: null },
        {
          steps: [
            step("a", {
              keep: null,
              foreach: "x\ny",
              budget: { minutes: 30, tokens: null },
            }),
            step("b", { keep: "none", foreach: "x" }),
            step("c", { keep: null, foreach: null }),
            choose("a"),
            choose("b"),
            choose("c"),
          ],
          ids: ["a", "b", "c", "choose", "choose-2", "choose-3"],
        },
      ),
    ).toEqual([
      {
        keep: "artifacts",
        state: ["cache/"],
        budget: { minutes: 30, tokens: null },
        workspace: "shared",
      },
      { keep: "none", state: ["cache/"], budget: null, workspace: "shared" },
      null,
      null,
      null,
      null,
    ]);
    expect(
      variants.variantStepsOf(
        { keep: "none" },
        {
          steps: [step("a", { keep: null, foreach: "x" }), choose("a")],
          ids: ["a", "choose"],
        },
      ),
    ).toEqual([
      { keep: "none", state: ["cache/"], budget: null, workspace: "shared" },
      null,
    ]);
  });

  it("plays from one start a flow: or workflow: foreach step a choose: step names, under the flow's keep, with no state, budget or lane", () => {
    expect(
      variants.variantStepsOf(
        { keep: "none" },
        {
          steps: [
            { kind: "flow", foreach: "x\ny" },
            { kind: "workflow", foreach: "x\ny" },
            { kind: "workflow", foreach: "x" },
            { kind: "workflow", foreach: null },
            choose("a"),
            choose("b"),
            choose("d"),
          ],
          ids: ["a", "b", "c", "d", "choose", "choose-2", "choose-3"],
        },
      ),
    ).toEqual([
      { keep: "none", state: [], budget: null, workspace: "shared" },
      { keep: "none", state: [], budget: null, workspace: "shared" },
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it.each([
    ["v1..v2", "v1.v2"],
    ["yarn.lock", "yarn-lock"],
    ["a.LOCK.", "a-lock"],
  ])("names the folder of %s so that Git takes its ref", (label, slug) => {
    expect(variants.slugOf(label)).toBe(slug);
  });
});
