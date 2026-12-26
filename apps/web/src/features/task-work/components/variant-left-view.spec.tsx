import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  VariantLeftView,
  type VariantLeftViewProps,
} from "~/features/task-work/components/variant-left-view";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const LEFT: VariantLeftViewProps = {
  label: "terse",
  kept: "careful",
  colour: "bg-variant-2",
  documents: [
    {
      name: "variants/terse/plan.md",
      path: `.verdikt/tasks/${TASK_ID}/variants/terse/plan.md`,
    },
    {
      name: "variants/terse/review.md",
      path: `.verdikt/tasks/${TASK_ID}/variants/terse/review.md`,
    },
  ],
  changes: <button type="button">1 file</button>,
};

async function renderLeft(props: VariantLeftViewProps) {
  const rootRoute = createRootRoute({
    component: () => <VariantLeftView {...props} />,
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  return {
    router,
    heading: await screen.findByRole("heading", {
      name: `${props.label} · not kept`,
    }),
  };
}

it("says which version the worktree holds, and leads to the changes and the artifacts of the variant", async () => {
  expect((await renderLeft(LEFT)).heading).toBeVisible();

  expect(
    screen.getByText("The worktree holds careful’s version."),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "1 file" })).toBeVisible();
  const artifacts = screen.getByRole("list", { name: "Artifacts · 2" });
  expect(
    within(artifacts)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["variants/terse/plan.md", "variants/terse/review.md"]);
  expect(
    screen.getByText(
      "The artifacts are documents of the task: on this device, and on the organization's server when it syncs.",
    ),
  ).toBeVisible();
  expect(screen.queryByText(/gone|read only/u)).not.toBeInTheDocument();
});

it("says none of the artifacts were added to the task when there are none", async () => {
  await renderLeft({ ...LEFT, documents: [] });

  expect(
    screen.getByText("None of its artifacts were added to the task."),
  ).toBeVisible();
  expect(screen.queryByText(/documents of the task/u)).not.toBeInTheDocument();
});

it("opens an artifact of the variant in the reader", async () => {
  const { router } = await renderLeft(LEFT);

  fireEvent.click(
    screen.getByRole("button", { name: "variants/terse/review.md" }),
  );

  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      tabs: [`.verdikt/tasks/${TASK_ID}/variants/terse/review.md`],
    });
  });
});
