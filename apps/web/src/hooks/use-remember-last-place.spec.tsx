import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useRememberLastPlace } from "~/hooks/use-remember-last-place";
import { recentPlaces } from "~/lib/recent-places";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: {
      list: () =>
        Promise.resolve({
          tasks: [
            { id: "mine", orgId: null },
            { id: "shared", orgId: NORTHWIND },
          ],
          flowConversations: [],
          toolConversations: [],
        }),
    },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

function Remember() {
  useRememberLastPlace();
  return <Outlet />;
}

function mount(path: string) {
  const rootRoute = createRootRoute({ component: Remember });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId",
        component: () => <p>My task</p>,
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/board/tasks/$taskId",
        staticData: { memberTask: true },
        component: () => <p>Member task</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  localStorage.clear();
});

it("remembers the task I open as my last place", async () => {
  mount("/tasks/mine");
  await screen.findByText("My task");

  await vi.waitFor(() => {
    expect(localStorage.getItem("verdikt:last-task:personal")).toBe("mine");
  });
  expect(recentPlaces()).toEqual([{ taskId: "mine", sessionId: null }]);
});

it("does not remember a member's task: it is not mine to land on", async () => {
  const router = mount("/tasks/mine");
  await screen.findByText("My task");
  await vi.waitFor(() => {
    expect(localStorage.getItem("verdikt:last-task:personal")).toBe("mine");
  });

  await act(() =>
    router.navigate({
      to: "/board/tasks/$taskId",
      params: { taskId: "theirs" },
    }),
  );
  await screen.findByText("Member task");

  expect(localStorage.getItem("verdikt:last-task:personal")).toBe("mine");
  expect(recentPlaces()).toEqual([{ taskId: "mine", sessionId: null }]);
});

it("remembers a task of an organisation as the last place of that organisation", async () => {
  mount("/tasks/shared");
  await screen.findByText("My task");

  await vi.waitFor(() => {
    expect(localStorage.getItem(`verdikt:last-task:${NORTHWIND}`)).toBe(
      "shared",
    );
  });
  expect(localStorage.getItem("verdikt:last-task:personal")).toBeNull();
});
