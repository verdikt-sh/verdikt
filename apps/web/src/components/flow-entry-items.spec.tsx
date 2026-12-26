import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { FlowEntryItems } from "~/components/flow-entry-items";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import type { FlowEntry, FlowEntryId } from "~/lib/flow-entries";
import { graphLink } from "~/lib/task-view-search";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const ENTRIES: readonly FlowEntry[] = [
  {
    id: "next-step",
    label: "Next step: /open-pr",
    shortcut: "next-flow-step",
    link: null,
  },
  {
    id: "show-in-graph",
    label: "Show in the graph",
    shortcut: null,
    link: graphLink(TASK_ID, { step: "review" }),
  },
];

async function openMenu() {
  const onRun = vi.fn<(id: FlowEntryId) => void>();
  const rootRoute = createRootRoute();
  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger>Flow actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <FlowEntryItems menu="dropdown" entries={ENTRIES} onRun={onRun} />
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  });
  const task = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$taskId",
    component: () => <p>Task page</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([home, task]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  fireEvent.pointerDown(
    await screen.findByRole("button", { name: "Flow actions" }),
    { button: 0, ctrlKey: false },
  );
  await screen.findByRole("menu");
  return { onRun, router };
}

it("runs an entry that is an action", async () => {
  const { onRun } = await openMenu();

  fireEvent.click(screen.getByRole("menuitem", { name: /^Next step/u }));

  expect(onRun).toHaveBeenCalledExactlyOnceWith("next-step");
});

it("links an entry that opens the graph, at the step asked", async () => {
  const { onRun, router } = await openMenu();
  const graph = screen.getByRole("menuitem", { name: "Show in the graph" });
  expect(graph.tagName).toBe("A");

  fireEvent.click(graph);

  expect(await screen.findByText("Task page")).toBeInTheDocument();
  expect(router.state.location.search).toMatchObject({
    graph: true,
    graphStep: "review",
  });
  expect(onRun).not.toHaveBeenCalled();
});
