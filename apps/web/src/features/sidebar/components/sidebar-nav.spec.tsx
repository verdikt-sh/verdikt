import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { SidebarNav } from "~/features/sidebar/components/sidebar-nav";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

async function renderNav(
  newTaskDisabledReason: string | null,
  {
    showBoard = false,
    insights = { runningOut: false },
    automationsToLookAt = 0,
    notSent = null,
    path = "/",
  }: Partial<ComponentProps<typeof SidebarNav>> & { path?: string } = {},
) {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <SidebarNav
          newTaskDisabledReason={newTaskDisabledReason}
          showBoard={showBoard}
          insights={insights}
          automationsToLookAt={automationsToLookAt}
          notSent={notSent}
        />
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/" }),
      createRoute({ getParentRoute: () => rootRoute, path: "/new-task" }),
      createRoute({ getParentRoute: () => rootRoute, path: "/board" }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/board/tasks/$taskId",
      }),
      createRoute({ getParentRoute: () => rootRoute, path: "/archived" }),
      createRoute({ getParentRoute: () => rootRoute, path: "/flows" }),
      createRoute({ getParentRoute: () => rootRoute, path: "/insights" }),
      createRoute({ getParentRoute: () => rootRoute, path: "/automations" }),
      createRoute({ getParentRoute: () => rootRoute, path: "/not-sent" }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/flows/$flowId",
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole("navigation", { name: "Main" });
  return { pathname: () => router.state.location.pathname };
}

it("lists New task and Archived in the main navigation", async () => {
  await renderNav(null);

  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(nav).toContainElement(screen.getByRole("link", { name: "New task" }));
  expect(nav).toContainElement(screen.getByRole("link", { name: "Archived" }));
});

it("leads to the Archived page, marked as the current page there", async () => {
  const { pathname } = await renderNav(null);

  fireEvent.click(screen.getByRole("link", { name: "Archived" }));

  await vi.waitFor(() => {
    expect(pathname()).toBe("/archived");
  });
  expect(screen.getByRole("link", { name: "Archived" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

it("offers New task as a link to its screen, with its shortcut in the tooltip", async () => {
  const { pathname } = await renderNav(null);
  const newTask = screen.getByRole("link", { name: "New task" });

  act(() => {
    newTask.focus();
  });

  expect(newTask).not.toHaveAttribute("aria-disabled");
  expect(await screen.findByRole("tooltip")).toHaveTextContent(/^New task⌘N$/);
  fireEvent.click(newTask);
  await vi.waitFor(() => {
    expect(pathname()).toBe("/new-task");
  });
});

it("marks New task as the current page on its screen", async () => {
  await renderNav(null, { path: "/new-task" });

  expect(screen.getByRole("link", { name: "New task" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

it("greys New task out, still focusable, does not lead anywhere, and gives only the reason in its tooltip", async () => {
  const { pathname } = await renderNav(
    "Needs Claude Code, which is not installed on this device.",
  );
  const newTask = screen.getByRole("button", { name: "New task" });

  act(() => {
    newTask.focus();
  });

  expect(newTask).toHaveAttribute("aria-disabled", "true");
  expect(newTask).toHaveFocus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    /^Needs Claude Code, which is not installed on this device\.$/,
  );
  fireEvent.click(newTask);
  expect(pathname()).toBe("/");
});

it("shows Board between New task and Archived when asked to", async () => {
  await renderNav(null, { showBoard: true });

  expect(screen.getByRole("navigation", { name: "Main" })).toHaveTextContent(
    /^New taskBoardArchivedFlowsAutomationsInsights$/u,
  );
});

it("leads to the Board, marked as the current page there", async () => {
  const { pathname } = await renderNav(null, { showBoard: true });

  fireEvent.click(screen.getByRole("link", { name: "Board" }));

  await vi.waitFor(() => {
    expect(pathname()).toBe("/board");
  });
  expect(screen.getByRole("link", { name: "Board" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

it("does not mark Board as the current page on a member's task", async () => {
  await renderNav(null, { showBoard: true, path: "/board/tasks/t-1" });

  expect(screen.getByRole("link", { name: "Board" })).not.toHaveAttribute(
    "aria-current",
  );
});

it("leaves Board out of the page when not asked to", async () => {
  await renderNav(null, { showBoard: false });

  expect(screen.queryByRole("link", { name: "Board" })).not.toBeInTheDocument();
  expect(screen.queryByText("Board")).not.toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Main" })).toHaveTextContent(
    /^New taskArchivedFlowsAutomationsInsights$/u,
  );
});

it("leads to Flows, marked as the current page there", async () => {
  const { pathname } = await renderNav(null);

  fireEvent.click(screen.getByRole("link", { name: "Flows" }));

  await vi.waitFor(() => {
    expect(pathname()).toBe("/flows");
  });
  expect(screen.getByRole("link", { name: "Flows" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

it("keeps Flows marked as the current page on one flow", async () => {
  await renderNav(null, { path: "/flows/personal%3A%3Aship" });

  expect(screen.getByRole("link", { name: "Flows" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

it("leads to Insights, last, still marked as the current page with a filter", async () => {
  const { pathname } = await renderNav(null, {
    showBoard: true,
    path: "/insights?period=7d",
  });

  expect(screen.getByRole("navigation", { name: "Main" })).toHaveTextContent(
    /^New taskBoardArchivedFlowsAutomationsInsights$/u,
  );
  const insights = screen.getByRole("link", { name: "Insights" });
  expect(insights).toHaveAttribute("aria-current", "page");
  fireEvent.click(screen.getByRole("link", { name: "Flows" }));
  await vi.waitFor(() => {
    expect(pathname()).toBe("/flows");
  });
  fireEvent.click(insights);
  await vi.waitFor(() => {
    expect(pathname()).toBe("/insights");
  });
});

it("warns on Insights when the organisation runs out of storage, and says why in its tooltip", async () => {
  await renderNav(null, { insights: { runningOut: true } });
  const insights = screen.getByRole("link", { name: /^Insights/u });

  expect(insights).toContainElement(
    screen.getByRole("img", { name: "Running out of storage" }),
  );
  act(() => {
    insights.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    /^Running out of storage$/u,
  );
});

it("counts the automations to look at beside Automations", async () => {
  await renderNav(null, { automationsToLookAt: 2 });

  expect(
    screen.getByRole("link", { name: "Automations 2 to look at" }),
  ).toBeVisible();
});

it("leaves the count out when no automation asks for the user", async () => {
  await renderNav(null);

  expect(screen.getByRole("link", { name: "Automations" })).toBeVisible();
});

it("leads to what is not sent, last and with its count, only when told of it", async () => {
  const { pathname } = await renderNav(null, { notSent: 3 });

  expect(screen.getByRole("navigation", { name: "Main" })).toHaveTextContent(
    /InsightsNot sent 3 to look at$/u,
  );
  fireEvent.click(screen.getByRole("link", { name: /^Not sent/u }));
  await vi.waitFor(() => {
    expect(pathname()).toBe("/not-sent");
  });
});

it("leaves Not sent out while everything is sent", async () => {
  await renderNav(null);

  expect(
    screen.queryByRole("link", { name: /^Not sent/u }),
  ).not.toBeInTheDocument();
});
