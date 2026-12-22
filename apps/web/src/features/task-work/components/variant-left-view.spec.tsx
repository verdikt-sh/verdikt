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
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const NOW = new Date("2026-12-18T11:00:00.000Z");

const LEFT: VariantLeftViewProps = {
  taskId: TASK_ID,
  label: "terse",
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
  transcript: {
    sessionId: SESSION_ID,
    title: "implement · terse",
    at: "2026-12-18T10:53:00.000Z",
  },
  now: NOW,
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

it("tells what is left of a variant that was not kept: its artifacts and its session, read only", async () => {
  expect((await renderLeft(LEFT)).heading).toBeVisible();

  expect(
    screen.getByText("Its worktree and its code are gone. What is left:"),
  ).toBeVisible();
  const artifacts = screen.getByRole("list", { name: "Artifacts · 2" });
  expect(
    within(artifacts)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["variants/terse/plan.md", "variants/terse/review.md"]);
  const session = screen.getByRole("link", { name: /implement · terse/ });
  expect(session).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/sessions/${SESSION_ID}`,
  );
  expect(within(session).getByText("7m · read only")).toBeVisible();
  expect(
    screen.getByText(
      "The artifacts are documents of the task: on this device, and on the organization's server when it syncs.",
    ),
  ).toBeVisible();
});

it("says no artifact was kept, and shows no session when the variant had none", async () => {
  await renderLeft({ ...LEFT, documents: [], transcript: null });

  expect(screen.getByText("No artifact was kept.")).toBeVisible();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.queryByText("Transcript")).not.toBeInTheDocument();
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
