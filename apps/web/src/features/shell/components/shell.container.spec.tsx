import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import type * as PanelsStorage from "~/features/shell/lib/panels-storage";
import { ShellContainer } from "~/features/shell/shell.container";

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost();
});

vi.mock("~/features/shell/lib/panels-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof PanelsStorage>();
  return {
    ...actual,
    readPanels: () => ({
      sidebar: { width: 260, folded: false },
      right: { width: 300, folded: true },
      reading: { width: 620 },
    }),
    writePanels: () => undefined,
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

function renderTaskPage(url: string) {
  const rootRoute = createRootRoute();
  const taskRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$taskId",
    component: () => (
      <ShellContainer sidebar={null} rightPanel={<p>task.md</p>} list={false}>
        <p>Task page</p>
      </ShellContainer>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([taskRoute]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  render(
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>,
  );
}

it("offers Show right panel in the header and at the edge of a task page whose hidden panel reads a document", async () => {
  renderTaskPage(`/tasks/${TASK_ID}?tabs=${encodeURIComponent('["task.md"]')}`);

  const header = await screen.findByRole("banner");
  const shown = screen.getAllByRole("button", { name: "Show right panel" });

  expect(
    within(header).getByRole("button", { name: "Show right panel" }),
  ).toBeVisible();
  expect(shown.filter((button) => !header.contains(button))).toHaveLength(1);
});

it("offers no Show right panel on a task page that reads no document", async () => {
  renderTaskPage(`/tasks/${TASK_ID}`);

  await screen.findByText("Task page");

  expect(
    screen.queryByRole("button", { name: /right panel/ }),
  ).not.toBeInTheDocument();
});
