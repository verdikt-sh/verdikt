import {
  StepChoiceDomainService,
  type Variant,
} from "@repo/core/modules/flow/domain/services/step-choice/step-choice.domain-service";
import { describe, expect, it } from "vitest";

const choices = new StepChoiceDomainService();

const VARIANTS: Variant[] = [
  {
    label: "A",
    setAside: null,
    kind: "skill",
    agent: "claude",
    flow: null,
    stepCount: null,
    durationMs: null,
    outputs: { plan: "plan-a.md" },
  },
  {
    label: "B",
    setAside: null,
    kind: "skill",
    agent: "claude",
    flow: null,
    stepCount: null,
    durationMs: null,
    outputs: { plan: "plan-b.md" },
  },
  {
    label: "C",
    setAside: null,
    kind: "skill",
    agent: "claude",
    flow: null,
    stepCount: null,
    durationMs: null,
    outputs: { plan: "plan-c.md" },
  },
];

describe("StepChoiceDomainService", () => {
  it("keeps the variants in file order and suggests none without a judge", () => {
    const choice = choices.choiceOf({ variants: VARIANTS, pick: null });

    expect(choice.variants.map(({ label }) => label)).toEqual(["A", "B", "C"]);
    expect(choice.suggested).toBeNull();
    expect(choice.variants.every(({ rank }) => rank === null)).toBe(true);
  });

  it("suggests the variant a judge names with a plain label", () => {
    const choice = choices.choiceOf({
      variants: VARIANTS,
      pick: { choice: " B\n", reasons: "Shorter.\nSafer." },
    });

    expect(choice.variants.map(({ label }) => label)).toEqual(["B", "A", "C"]);
    expect(choice.suggested).toBe("B");
    expect(choice.reasons).toEqual(["Shorter.", "Safer."]);
    expect(choice.variants[0]).toMatchObject({ rank: 1, score: null, why: [] });
  });

  it("orders the variants by the ranking a judge writes as JSON, its unknown labels left out", () => {
    const choice = choices.choiceOf({
      variants: VARIANTS,
      pick: {
        choice: JSON.stringify([
          { label: "C", score: 0.9, why: ["Smallest diff"] },
          { label: "Z", score: 0.8 },
          { label: "A", why: "Covers the tests" },
        ]),
        reasons: null,
      },
    });

    expect(
      choice.variants.map(({ label, rank, score, why }) => ({
        label,
        rank,
        score,
        why,
      })),
    ).toEqual([
      { label: "C", rank: 1, score: 0.9, why: ["Smallest diff"] },
      { label: "A", rank: 2, score: null, why: ["Covers the tests"] },
      { label: "B", rank: null, score: null, why: [] },
    ]);
    expect(choice.suggested).toBe("C");
    expect(choice.reasons).toEqual([]);
  });

  it("suggests nothing when the judge names no variant", () => {
    const choice = choices.choiceOf({
      variants: VARIANTS,
      pick: { choice: "D", reasons: null },
    });

    expect(choice.suggested).toBeNull();
    expect(choice.variants.map(({ label }) => label)).toEqual(["A", "B", "C"]);
  });

  it("keeps a variant as its outputs and its label as the outcome", () => {
    const choice = choices.choiceOf({ variants: VARIANTS, pick: null });

    expect(choices.outputsOf(choice, "B")).toEqual({
      plan: "plan-b.md",
      outcome: "B",
    });
    expect(choices.outputsOf(choice, "D")).toBeNull();
  });
});
