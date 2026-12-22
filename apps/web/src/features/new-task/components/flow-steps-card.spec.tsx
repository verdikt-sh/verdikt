import type { FlowStep } from "@repo/sdk";
import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { FlowStepsCard } from "~/features/new-task/components/flow-steps-card";

function step(overrides: Partial<FlowStep>): FlowStep {
  return {
    id: "try",
    kind: "skill",
    next: [],
    skill: "implement",
    args: null,
    description: null,
    transition: "goes-on",
    model: null,
    effort: null,
    problem: null,
    place: null,
    variantStep: false,
    listInput: null,
    ...overrides,
  };
}

const STEPS = [
  step({ id: "try", variantStep: true, listInput: "variants" }),
  step({ id: "rank", skill: "rank-variants" }),
  step({ id: "pick", kind: "choose", skill: "pick", transition: "waits" }),
];

it("reads the steps of a flow whose variants run from the same start, with the count of checked variants", () => {
  render(
    <FlowStepsCard
      steps={STEPS}
      values={{ variants: '["careful",{"label":"terse"}]' }}
    />,
  );

  const rows = within(screen.getByRole("list", { name: "Steps" })).getAllByRole(
    "listitem",
  );
  expect(rows.map((row) => row.textContent)).toEqual([
    "trythe 2 variants below, one after another, each from the same start1 of 3",
    "rank/rank-variants2 of 3",
    "pickpick3 of 3",
  ]);
});

it("shows nothing for a flow with no step of variants", () => {
  const { container } = render(
    <FlowStepsCard steps={[step({ id: "plan" })]} values={{}} />,
  );

  expect(container).toBeEmptyDOMElement();
});
