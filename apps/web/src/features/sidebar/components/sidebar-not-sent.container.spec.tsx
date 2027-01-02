import type { Task, UnsentItem } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { TooltipProvider } from "~/components/ui/tooltip";
import { SidebarContainer } from "~/features/sidebar/sidebar.container";
import {
  serverQuery,
  syncStatusQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { unsentListQuery } from "~/lib/unsent-list-query";

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({}),
);

function task(id: string): Task {
  return {
    id,
    title: `Task ${id}`,
    orgId: NORTHWIND_ID,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch: null,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: `/w/${id}`,
      failure: null,
    },
    state: "on",
  };
}

function unsentIn(taskId: string): UnsentItem {
  return {
    kind: "document",
    rowId: `document-of-${taskId}`,
    taskId,
  } as UnsentItem;
}

function renderSidebar(
  count: number,
  { shown, unsent }: { shown: string | null; unsent: readonly string[] },
): { queryClient: QueryClient } {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(serverQuery().queryKey, {
    connections: [],
    shown,
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: Array.from({ length: count }, (_, index) => ({
      ...task(`t${index}`),
      orgId: shown,
    })),
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  queryClient.setQueryData(syncStatusQuery().queryKey, {
    orgId: shown,
    status: { state: "synced" },
    unsent: { count: unsent.length, waiting: 0, version: 1, trouble: false },
    unsentElsewhere: [],
    live: true,
    restored: null,
    pulled: 0,
    next: 1,
  });
  queryClient.setQueryData(
    unsentListQuery({ orgId: NORTHWIND_ID, version: 1 }).queryKey,
    { items: unsent.map(unsentIn) },
  );
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <TooltipProvider>
          <SidebarContainer footer={null} />
        </TooltipProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient };
}

function watchersOfTheUnsent(queryClient: QueryClient): number {
  return (
    queryClient
      .getQueryCache()
      .find({ queryKey: syncStatusQuery().queryKey })
      ?.getObserversCount() ?? 0
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("marks the tasks that hold something not sent, and no other", async () => {
  renderSidebar(4, { shown: NORTHWIND_ID, unsent: ["t1", "t3", "t1"] });

  expect(
    await screen.findByRole("treeitem", {
      name: "Task t1, Something here is not sent",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("treeitem", {
      name: "Task t3, Something here is not sent",
    }),
  ).toBeInTheDocument();
  expect(screen.getByRole("treeitem", { name: "Task t0" })).toBeVisible();
  expect(screen.getByRole("treeitem", { name: "Task t2" })).toBeVisible();
});

it("marks nothing in the personal space, which sends nothing", async () => {
  renderSidebar(2, { shown: null, unsent: ["t1"] });

  expect(
    await screen.findByRole("treeitem", { name: "Task t1" }),
  ).toBeVisible();
});

it("watches what is not sent as many times for twenty tasks as for two", async () => {
  const { queryClient: few } = renderSidebar(2, {
    shown: NORTHWIND_ID,
    unsent: [],
  });
  await screen.findByRole("treeitem", { name: "Task t1" });
  const watchersForFew = watchersOfTheUnsent(few);

  const { queryClient: many } = renderSidebar(20, {
    shown: NORTHWIND_ID,
    unsent: [],
  });
  await screen.findByRole("treeitem", { name: "Task t19" });

  expect(watchersForFew).toBeGreaterThan(0);
  expect(watchersOfTheUnsent(many)).toBe(watchersForFew);
});
