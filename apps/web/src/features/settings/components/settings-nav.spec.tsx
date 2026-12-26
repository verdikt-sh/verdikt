import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { SettingsNav } from "~/features/settings/components/settings-nav";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

function renderAt(path: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <Outlet />
      </TooltipProvider>
    ),
  });
  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <p>Home</p>,
  });
  const settings = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings/$section",
    component: () => <SettingsNav back={{ to: "/", search: {} }} />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([home, settings]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return { pathname: () => router.state.location.pathname };
}

it("groups the sections under Preferences, Agents and Workspace", async () => {
  renderAt("/settings/organization");

  const nav = await screen.findByRole("navigation", { name: "Settings" });
  expect(
    within(within(nav).getByRole("group", { name: "Preferences" }))
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual([
    "Appearance",
    "Default editor",
    "Shortcuts",
    "Notifications",
    "Reports",
  ]);
  expect(
    within(within(nav).getByRole("group", { name: "Agents" }))
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["Scripts", "Secrets", "Claude Code", "Text given to agents"]);
  expect(
    within(nav)
      .getAllByRole("group")
      .map((group) => group.getAttribute("aria-label")),
  ).toEqual(["Preferences", "Agents", "Workspace"]);
  expect(
    within(within(nav).getByRole("group", { name: "Workspace" }))
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["Organization", "About"]);
});

it("links each section to its own address and marks the one on display", async () => {
  renderAt("/settings/about");

  const about = await screen.findByRole("link", { name: "About" });
  expect(about).toHaveAttribute("href", "/settings/about");
  expect(about).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Shortcuts" })).toHaveAttribute(
    "href",
    "/settings/shortcuts",
  );
  expect(
    screen.getByRole("link", { name: "Organization" }),
  ).not.toHaveAttribute("aria-current");
});

it("goes back to the app, naming Esc in its tooltip", async () => {
  const { pathname } = renderAt("/settings/shortcuts");
  const back = await screen.findByRole("link", { name: "Back to app" });

  act(() => {
    back.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    /^Back to appEsc$/,
  );

  fireEvent.click(back);
  expect(await screen.findByText("Home")).toBeInTheDocument();
  expect(pathname()).toBe("/");
});
