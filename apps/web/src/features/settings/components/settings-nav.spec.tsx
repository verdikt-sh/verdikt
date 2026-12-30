import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { SettingsNav } from "~/features/settings/components/settings-nav";
import type { Setting } from "~/features/settings/lib/setting";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

function renderAt(path: string) {
  const onFind = vi.fn<(setting: Setting) => void>();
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
    path: "/settings/$",
    component: () => (
      <SettingsNav
        back={{ to: "/", search: {} }}
        organisations={[
          { orgId: "org-1", name: "Northwind" },
          { orgId: "org-2", name: "Contoso" },
        ]}
        onFind={onFind}
      />
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([home, settings]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return { onFind, pathname: () => router.state.location.pathname };
}

it("groups the general sections, then the pages of all organizations, of each organisation and of Personal", async () => {
  renderAt("/settings/general");

  const nav = await screen.findByRole("navigation", { name: "Settings" });
  expect(
    within(nav)
      .getAllByRole("group")
      .map((group) => [
        group.getAttribute("aria-label"),
        ...within(group)
          .getAllByRole("link")
          .map((link) => link.textContent),
      ]),
  ).toEqual([
    ["You", "General", "Appearance", "Notifications", "Shortcuts"],
    ["Work", "Agents", "Open in", "Scripts"],
    ["All organizations", "Organizations", "Secrets"],
    ["Northwind", "Organization", "Secrets"],
    ["Contoso", "Organization", "Secrets"],
    ["Personal", "Secrets"],
  ]);
});

it("links the pages of each space to that space's own address", async () => {
  renderAt("/settings/organizations/org-2/secrets");

  const nav = await screen.findByRole("navigation", { name: "Settings" });
  const hrefs = (group: string) =>
    within(within(nav).getByRole("group", { name: group }))
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
  expect(hrefs("All organizations")).toEqual([
    "/settings/organizations",
    "/settings/common/secrets",
  ]);
  expect(hrefs("Northwind")).toEqual([
    "/settings/organizations/org-1",
    "/settings/organizations/org-1/secrets",
  ]);
  expect(hrefs("Contoso")).toEqual([
    "/settings/organizations/org-2",
    "/settings/organizations/org-2/secrets",
  ]);
  expect(hrefs("Personal")).toEqual(["/settings/personal/secrets"]);
  const contoso = within(within(nav).getByRole("group", { name: "Contoso" }));
  expect(contoso.getByRole("link", { name: "Secrets" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(
    contoso.getByRole("link", { name: "Organization" }),
  ).not.toHaveAttribute("aria-current");
});

it("links each section to its own address and marks the one on display", async () => {
  renderAt("/settings/general");

  const general = await screen.findByRole("link", { name: "General" });
  expect(general).toHaveAttribute("href", "/settings/general");
  expect(general).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Open in" })).toHaveAttribute(
    "href",
    "/settings/open-in",
  );
  expect(
    screen.getByRole("link", { name: "Organizations" }),
  ).not.toHaveAttribute("aria-current");
});

async function searchFor(text: string): Promise<HTMLElement> {
  const field = await screen.findByRole("searchbox", {
    name: "Search settings",
  });
  await userEvent.type(field, text);
  return field;
}

it("shows the settings that match in place of the sections, and opens the first on Enter", async () => {
  const { onFind, pathname } = renderAt("/settings/general");
  await searchFor("sound");

  const results = screen.getByRole("group", { name: "Results" });
  expect(
    within(results).getByRole("link", { name: /^Play a sound/u }),
  ).toHaveTextContent("Play a soundNotifications");
  expect(screen.queryByRole("group", { name: "You" })).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() => {
    expect(pathname()).toBe("/settings/notifications");
  });
  expect(onFind.mock.lastCall?.[0]).toMatchObject({ title: "Play a sound" });
});

it("marks only the result Enter opens, even when others are on the page shown", async () => {
  renderAt("/settings/general");
  await searchFor("report");

  const [first, ...others] = within(
    screen.getByRole("group", { name: "Results" }),
  ).getAllByRole("link");
  expect(first).toHaveAttribute("data-selected", "true");
  expect(others.length).toBeGreaterThan(0);
  for (const other of others) {
    expect(other).toHaveAttribute("data-selected", "false");
  }
  expect(others.at(-1)).toHaveTextContent(/^General$/u);
});

it("goes down the results with the arrows, and back up to the field", async () => {
  const { onFind, pathname } = renderAt("/settings/general");
  const field = await searchFor("flow");
  const [first, second] = within(
    screen.getByRole("group", { name: "Results" }),
  ).getAllByRole("link");

  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  expect(second).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}");
  expect(first).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}");
  expect(field).toHaveFocus();

  await userEvent.click(
    screen.getByRole("link", { name: /^Changing a flow/u }),
  );
  await vi.waitFor(() => {
    expect(pathname()).toBe("/settings/agents");
  });
  expect(onFind.mock.lastCall?.[0]).toMatchObject({ title: "Changing a flow" });
});

it("clears the search on Esc before Esc can close Settings", async () => {
  renderAt("/settings/general");
  const field = await searchFor("sound");
  const reached: boolean[] = [];
  const listen = (event: KeyboardEvent) => {
    reached.push(event.defaultPrevented);
  };
  window.addEventListener("keydown", listen);

  await userEvent.keyboard("{ArrowDown}{Escape}");
  expect(field).toHaveValue("");
  expect(field).toHaveFocus();
  expect(screen.getByRole("group", { name: "You" })).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");

  window.removeEventListener("keydown", listen);
  expect(reached.slice(-2)).toEqual([true, false]);
});

it("leaves the keys alone while a word is being composed", async () => {
  renderAt("/settings/general");
  const field = await searchFor("flow");

  fireEvent.keyDown(field, { key: "ArrowDown", isComposing: true });
  expect(field).toHaveFocus();
  fireEvent.keyDown(field, { key: "Escape", isComposing: true });
  expect(field).toHaveValue("flow");
});

it("tells a screen reader how many settings match, then which one it shows, the focus still in the field", async () => {
  renderAt("/settings/general");
  const status = await screen.findByRole("status");
  expect(status).toBeEmptyDOMElement();

  const field = await searchFor("play a sound");
  expect(status).toHaveTextContent("1 result");
  await userEvent.keyboard("{Enter}");
  expect(status).toHaveTextContent("Play a sound shown in Notifications");
  expect(field).toHaveFocus();

  await userEvent.clear(field);
  expect(status).toBeEmptyDOMElement();
  await userEvent.type(field, "report");
  expect(status).toHaveTextContent(/^\d+ results$/u);
});

it("says so when no setting matches, and Enter then goes nowhere", async () => {
  const { pathname } = renderAt("/settings/general");
  await searchFor("zzgl{Enter}");

  expect(screen.getByRole("status")).toHaveTextContent("No setting matches.");
  expect(pathname()).toBe("/settings/general");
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
