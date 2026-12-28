import type { ShortcutFired, ShortcutId } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { ShortcutsContainer } from "~/features/shortcuts/shortcuts.container";

const host = vi.hoisted(() => ({
  pageChunk: Promise.withResolvers<void>(),
  listeners: new Set<(fired: ShortcutFired) => void>(),
}));

vi.mock(
  "~/features/shortcuts/components/page-shortcuts",
  async (importOriginal) => {
    await host.pageChunk.promise;
    return importOriginal();
  },
);

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    openIn: { openTask: () => Promise.resolve({ shown: "" }) },
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      find: () =>
        Promise.resolve({
          installation: {
            agent: "Claude",
            path: "/usr/local/bin/claude",
            version: "2.1.0",
          },
        }),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    onShortcut: (listener: (fired: ShortcutFired) => void) => {
      host.listeners.add(listener);
      return () => host.listeners.delete(listener);
    },
  };
});

function fire(id: ShortcutId): void {
  act(() => {
    for (const listener of host.listeners) {
      listener({ id, index: 0 });
    }
  });
}

it("acts on a chord pressed before the page's shortcuts are loaded, once they are", async () => {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <ShortcutsContainer />
        <Outlet />
      </>
    ),
  });
  const screens = (
    [
      ["/new-task", "New task"],
      ["/settings", "Settings"],
    ] as const
  ).map(([routePath, text]) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: routePath,
      component: () => <h1>{text}</h1>,
    }),
  );
  const router = createRouter({
    routeTree: rootRoute.addChildren(screens),
    history: createMemoryHistory({ initialEntries: ["/new-task"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  expect(
    await screen.findByRole("heading", { name: "New task" }),
  ).toBeInTheDocument();

  fire("settings");
  await act(async () => {
    host.pageChunk.resolve();
    await host.pageChunk.promise;
  });

  await waitFor(() => {
    expect(router.state.location.pathname).toBe("/settings");
  });
});
