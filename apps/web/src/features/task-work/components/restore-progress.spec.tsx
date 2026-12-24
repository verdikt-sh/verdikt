import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { RestoreProgress } from "~/features/task-work/components/restore-progress";
import type { RestoreStepView } from "~/lib/restore-steps";

const STEPS: RestoreStepView[] = [
  {
    step: "worktree",
    state: "done",
    label: "Worktree recreated",
    detail: [
      { text: "/repos/api/fix", code: true },
      { text: " · on ", code: false },
      { text: "fix", code: true },
    ],
  },
  {
    step: "documents",
    state: "done",
    label: "Documents put back",
    detail: [
      { text: "2 documents in ", code: false },
      { text: "docs", code: true },
    ],
  },
  {
    step: "launch",
    state: "now",
    label: "Running launch…",
    detail: [{ text: ".verdikt/launch.sh · VERDIKT_PORT=4310", code: true }],
  },
  {
    step: "resume",
    state: "next",
    label: "Resuming the conversation",
    detail: null,
  },
];

it("names itself, says the task is restored at the same path, and lists the steps in order with their state", () => {
  render(
    <RestoreProgress
      onCheckout={false}
      variant="task"
      base={null}
      steps={STEPS}
    />,
  );

  const status = screen.getByRole("status", { name: "Restoring" });
  expect(within(status).getByText("Restoring the task")).toBeVisible();
  expect(
    within(status).getByText(
      "The same path as before, so the paths quoted in the conversation stay valid.",
    ),
  ).toBeVisible();
  const items = within(status).getAllByRole("listitem");
  expect(items.map((item) => [item.dataset.state, item.textContent])).toEqual([
    ["done", "Done: Worktree recreated/repos/api/fix · on fix"],
    ["done", "Done: Documents put back2 documents in docs"],
    [
      "now",
      "In progress: Running launch….verdikt/launch.sh · VERDIKT_PORT=4310",
    ],
    ["next", "Not started: Resuming the conversation"],
  ]);
});

it("links each step to the next by a line, tinted under a done step, and draws none under the last", () => {
  render(
    <RestoreProgress
      onCheckout={false}
      variant="task"
      base={null}
      steps={STEPS.map((step) =>
        step.step === "launch" ? { ...step, state: "failed" } : step,
      )}
    />,
  );

  const lines = screen.getAllByRole("listitem").map((item) =>
    within(item)
      .queryAllByRole("generic", { hidden: true })
      .filter((shape) => shape.getAttribute("aria-hidden") === "true"),
  );
  expect(lines.map((drawn) => drawn.length)).toEqual([1, 1, 1, 0]);
  expect(lines[0]?.[0]).toHaveClass("bg-success/40");
  expect(lines[1]?.[0]).toHaveClass("bg-success/40");
  expect(lines[2]?.[0]).toHaveClass("bg-border");
});

it("sets the paths, the branch and the commands of a detail as code", () => {
  render(
    <RestoreProgress
      onCheckout={false}
      variant="task"
      base={null}
      steps={STEPS}
    />,
  );

  expect(screen.getByText("/repos/api/fix").tagName).toBe("CODE");
  expect(screen.getByText("docs").tagName).toBe("CODE");
  expect(
    screen.getByText(".verdikt/launch.sh · VERDIKT_PORT=4310").tagName,
  ).toBe("CODE");
});

it("says each step's state in words, not only by its mark", () => {
  render(
    <RestoreProgress
      onCheckout={false}
      variant="task"
      base={null}
      steps={STEPS.map((step) =>
        step.step === "launch" ? { ...step, state: "failed" } : step,
      )}
    />,
  );

  const states = screen
    .getAllByRole("listitem")
    .map((item) =>
      within(item).getByText(/^(Done|In progress|Not started|Failed):$/),
    );
  expect(states.map((state) => state.textContent)).toEqual([
    "Done: ",
    "Done: ",
    "Failed: ",
    "Not started: ",
  ]);
  for (const state of states) {
    expect(state).toHaveClass("sr-only", { exact: true });
  }
});

it("shows the log under the launch step while it runs, and the actions below the steps", () => {
  render(
    <RestoreProgress
      onCheckout={false}
      variant="task"
      base={null}
      steps={STEPS}
      log={<p>launch log</p>}
      actions={<p>try again</p>}
    />,
  );

  const items = screen.getAllByRole("listitem");
  expect(within(items[2] as HTMLElement).getByText("launch log")).toBeVisible();
  expect(
    within(screen.getByRole("list")).queryByText("try again"),
  ).not.toBeInTheDocument();
  expect(screen.getByText("try again")).toBeVisible();
});

it("leaves the log out when launch is not the step under way", () => {
  render(
    <RestoreProgress
      onCheckout={false}
      variant="task"
      base={null}
      steps={STEPS.map((step) =>
        step.step === "launch" ? { ...step, state: "failed" } : step,
      )}
      log={<p>launch log</p>}
    />,
  );

  expect(screen.queryByText("launch log")).not.toBeInTheDocument();
  expect(screen.getAllByRole("listitem")[2]?.dataset.state).toBe("failed");
});

it("says the worktree is restored at the same path", () => {
  render(
    <RestoreProgress
      onCheckout={false}
      variant="worktree"
      base="main"
      steps={STEPS}
    />,
  );

  const status = screen.getByRole("status", { name: "Restoring" });
  expect(within(status).getByText("Restoring the worktree")).toBeVisible();
  expect(
    within(status).getByText(
      "The same path as before, so the paths quoted in the conversation stay valid.",
    ),
  ).toBeVisible();
});

it("says a new worktree starts from the base, at the same path", () => {
  render(
    <RestoreProgress
      onCheckout={false}
      variant="new-worktree"
      base="main"
      steps={STEPS}
    />,
  );

  const status = screen.getByRole("status", { name: "Restoring" });
  expect(within(status).getByText("Starting from main")).toBeVisible();
  expect(
    within(status).getByText(
      "A new worktree at the same path. The documents and the conversation are kept.",
    ),
  ).toBeVisible();
});

it("says a new worktree starts from HEAD when the repository has no base", () => {
  render(
    <RestoreProgress
      onCheckout={false}
      variant="new-worktree"
      base={null}
      steps={STEPS}
    />,
  );

  expect(screen.getByText("Starting from HEAD")).toBeVisible();
});
