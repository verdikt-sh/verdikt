import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { PhaseAgents } from "~/features/task-work/components/phase-agents";

it("lists each agent of the phase with its status", () => {
  render(
    <PhaseAgents
      agents={[
        { label: "check tests", status: "running" },
        { label: "check types", status: "done" },
        { label: "check lint", status: "stopped" },
      ]}
    />,
  );

  const band = screen.getByRole("region", { name: "Phase agents" });
  const items = within(band).getAllByRole("listitem");
  expect(items.map((item) => item.textContent)).toEqual([
    "check tests",
    "check types",
    "check lint",
  ]);
  expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
    "check tests, running",
    "check types, done",
    "check lint, stopped",
  ]);
  expect(within(items[0] ?? band).getByRole("img")).toHaveAccessibleName(
    "Working",
  );
});

it("says the phase has no agent yet", () => {
  render(<PhaseAgents agents={[]} />);

  expect(
    within(screen.getByRole("region", { name: "Phase agents" })).getByText(
      "No agent yet",
    ),
  ).toBeInTheDocument();
});
