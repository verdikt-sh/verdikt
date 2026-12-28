import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { BannerSlotProvider } from "~/components/app-shell/banner-slot";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { FirstLaunchContainer } from "~/features/first-launch/first-launch.container";
import { completeFirstLaunch, guardFirstLaunch } from "~/lib/first-launch";

const host = vi.hoisted(() => ({
  find: vi.fn<() => Promise<unknown>>(),
  get: vi.fn<() => Promise<unknown>>(),
  set: vi.fn<(choice: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      find: () => host.find(),
    },
    preference: {
      get: () => host.get(),
      set: (choice: unknown) => host.set(choice),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const FOUND = {
  installation: {
    agent: "Claude",
    path: "/opt/homebrew/bin/claude",
    version: "2.4.1",
  },
};
const DONE = { name: "firstLaunch", value: "done" };

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.find.mockReset();
  host.get.mockReset();
  host.get.mockResolvedValue({ theme: "system", firstLaunch: "pending" });
  host.set.mockReset();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function openFirstLaunch() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({
    component: () => (
      <TooltipProvider>
        <BannerSlotProvider>
          <ToasterMount />
          <Outlet />
        </BannerSlotProvider>
      </TooltipProvider>
    ),
  });
  const firstLaunch = createRoute({
    getParentRoute: () => rootRoute,
    path: "/first-launch",
    component: FirstLaunchContainer,
  });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    beforeLoad: guardFirstLaunch,
    component: () => <p>The app</p>,
  });
  const settings = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    beforeLoad: guardFirstLaunch,
    component: () => <p>The settings</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([firstLaunch, app, settings]),
    history: createMemoryHistory({ initialEntries: ["/first-launch"] }),
    context: { queryClient },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function firstLaunchWritten(): boolean {
  let written = true;
  completeFirstLaunch(() => {
    written = false;
    return Promise.resolve();
  });
  return written;
}

it("marks the first launch done and goes into the app on Continue without agents", async () => {
  host.find.mockResolvedValue({ installation: null });
  host.set.mockResolvedValue(null);
  openFirstLaunch();

  fireEvent.click(
    await screen.findByRole("link", { name: "Continue without agents" }),
  );

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(firstLaunchWritten()).toBe(true);
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledExactlyOnceWith(DONE);
  });
});

it("marks the first launch done and goes into the app on Open Verdikt", async () => {
  host.find.mockResolvedValue(FOUND);
  host.set.mockResolvedValue(null);
  openFirstLaunch();

  fireEvent.click(await screen.findByRole("link", { name: /Open Verdikt/ }));

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(firstLaunchWritten()).toBe(true);
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledExactlyOnceWith(DONE);
  });
});

it("marks the first launch done and goes into the app on ⌘↵", async () => {
  host.find.mockResolvedValue(FOUND);
  host.set.mockResolvedValue(null);
  openFirstLaunch();
  await screen.findByRole("link", { name: /Open Verdikt/ });

  fireEvent.keyDown(window, { key: "Enter", metaKey: true });

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(firstLaunchWritten()).toBe(true);
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledExactlyOnceWith(DONE);
  });
});

it("says the change was not saved and keeps the user in the app when the host refuses it", async () => {
  host.find.mockResolvedValue({ installation: null });
  host.set.mockRejectedValue(new Error("refused"));
  const router = openFirstLaunch();

  fireEvent.click(
    await screen.findByRole("link", { name: "Continue without agents" }),
  );

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();

  await router.navigate({ to: "/settings" });

  expect(await screen.findByText("The settings")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/settings");
  expect(host.get).not.toHaveBeenCalled();
});

it("writes nothing more when the first launch was already passed", async () => {
  completeFirstLaunch(() => Promise.resolve());
  host.find.mockResolvedValue({ installation: null });
  openFirstLaunch();

  fireEvent.click(
    await screen.findByRole("link", { name: "Continue without agents" }),
  );

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(host.set).not.toHaveBeenCalled();
  expect(firstLaunchWritten()).toBe(true);
});
