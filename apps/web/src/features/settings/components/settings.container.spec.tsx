import type { Server, ServerConnection } from "@repo/sdk";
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
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { TooltipProvider } from "~/components/ui/tooltip";
import { SettingsContainer } from "~/features/settings/settings.container";
import { useRememberAppScreen } from "~/hooks/use-remember-app-screen";
import { rememberAppScreen } from "~/lib/app-screen";
import { serverQuery } from "~/lib/host-queries";

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost(),
);

const SOLO: Server = { shown: null, connections: [] };

const NORTHWIND: ServerConnection = {
  orgId: NORTHWIND_ID,
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: null },
  link: "reachable",
  incompatibility: null,
};

const SCREENS = [
  { name: "a task", at: "/tasks/t1" },
  { name: "a session", at: "/tasks/t1/sessions/s1" },
  { name: "New task", at: "/new-task?flow=none&repo=r1" },
  { name: "Flows", at: "/flows" },
  {
    name: "a flow",
    at: "/flows/project%3A%2Fcode%2F%24HOME%2Fplatform%3Aship?tabs=%5B%22a.md%22%5D",
  },
  { name: "Archived", at: "/archived" },
] as const;

const WAYS = {
  Esc: () => userEvent.keyboard("{Escape}"),
  "Back to app": () =>
    userEvent.click(screen.getByRole("link", { name: "Back to app" })),
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  rememberAppScreen({ to: "/", search: {} }, null);
  return () => {
    vi.unstubAllGlobals();
  };
});

function Shell() {
  useRememberAppScreen();
  return <Outlet />;
}

function openAt(at: string, { server = SOLO }: { server?: Server } = {}) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(serverQuery().queryKey, server);
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <Outlet />
      </TooltipProvider>
    ),
  });
  const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: Shell,
  });
  const settingsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    component: SettingsContainer,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      appRoute.addChildren([
        createRoute({
          getParentRoute: () => appRoute,
          path: "/insights",
          loader: () => new Promise<never>(() => undefined),
        }),
        ...[
          "/",
          "/tasks/$taskId",
          "/tasks/$taskId/sessions/$sessionId",
          "/new-task",
          "/flows",
          "/flows/$flowId",
          "/archived",
          "/board",
        ].map((path) =>
          createRoute({
            getParentRoute: () => appRoute,
            path,
            component: () => <p>The app</p>,
          }),
        ),
      ]),
      settingsRoute.addChildren([
        createRoute({
          getParentRoute: () => settingsRoute,
          path: "$section",
          component: () => <p>A section</p>,
        }),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    start: (to: string) => {
      act(() => {
        void router.navigate({ to });
      });
    },
    href: () => router.state.location.href,
    openSettings: async () => {
      await act(() => router.navigate({ to: "/settings/general" }));
      await screen.findByText("A section");
    },
    show: (next: Server) => {
      act(() => {
        queryClient.setQueryData(serverQuery().queryKey, next);
      });
    },
  };
}

it.each(
  SCREENS.flatMap((shown) =>
    (["Esc", "Back to app"] as const).map((way) => ({ ...shown, way })),
  ),
)(
  "goes back to $name on $way, whatever the sections opened since",
  async ({ at, way }) => {
    const app = openAt(at);
    await screen.findByText("The app");
    await app.openSettings();
    await userEvent.click(screen.getByRole("link", { name: "Shortcuts" }));
    await userEvent.click(screen.getByRole("link", { name: "Secrets" }));
    await vi.waitFor(() => {
      expect(app.href()).toBe("/settings/secrets");
    });

    await WAYS[way]();

    expect(await screen.findByText("The app")).toBeInTheDocument();
    expect(app.href()).toBe(at);
  },
);

it("goes back to the last screen, not to the one Settings was closed on before", async () => {
  const app = openAt("/flows");
  await screen.findByText("The app");
  await app.openSettings();
  await WAYS.Esc();
  await screen.findByText("The app");
  await userEvent.click(document.body);
  await app.openSettings();
  expect(screen.getByRole("link", { name: "Back to app" })).toHaveAttribute(
    "href",
    "/flows",
  );
});

it("goes back to a screen still loading when Settings was opened over it", async () => {
  const app = openAt("/flows");
  await screen.findByText("The app");
  app.start("/insights");
  await app.openSettings();

  expect(screen.getByRole("link", { name: "Back to app" })).toHaveAttribute(
    "href",
    "/insights",
  );
});

it("goes home when Settings is the first screen shown", async () => {
  const app = openAt("/settings/general");
  await screen.findByText("A section");

  await WAYS.Esc();

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(app.href()).toBe("/");
});

it.each([
  { at: "/tasks/t1", from: null, to: "org-1", back: "/" },
  { at: "/board", from: "org-1", to: null, back: "/" },
  { at: "/board", from: "org-1", to: "org-2", back: "/" },
  { at: "/new-task?flow=none", from: null, to: "org-1" },
  { at: "/flows", from: "org-1", to: null },
])(
  "goes back to $back from $at once Settings shows the space $to instead of $from",
  async ({ at, from, to, back = at }) => {
    const app = openAt(at, { server: { ...SOLO, shown: from } });
    await screen.findByText("The app");
    await app.openSettings();
    const link = screen.getByRole("link", { name: "Back to app" });
    expect(link).toHaveAttribute("href", at);

    app.show({ ...SOLO, shown: to });

    await vi.waitFor(() => {
      expect(link).toHaveAttribute("href", back);
    });
  },
);

it.each([
  { shown: null, connections: [], label: "Connect…" },
  { shown: null, connections: [NORTHWIND], label: "Organizations" },
  { shown: NORTHWIND_ID, connections: [NORTHWIND], label: "Northwind" },
])(
  "names the organisation section $label",
  async ({ shown, connections, label }) => {
    openAt("/settings/general", { server: { shown, connections } });

    expect(await screen.findByRole("link", { name: label })).toHaveAttribute(
      "href",
      "/settings/organization",
    );
  },
);
