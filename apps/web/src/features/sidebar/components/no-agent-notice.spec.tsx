import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { NoAgentNotice } from "~/features/sidebar/components/no-agent-notice";

async function renderNotice() {
  const rootRoute = createRootRoute();
  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: NoAgentNotice,
  });
  const firstLaunch = createRoute({
    getParentRoute: () => rootRoute,
    path: "/first-launch",
    component: () => <p>First launch</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([home, firstLaunch]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByText("No coding agent found");
}

it("says no agent was found and what can still be done", async () => {
  await renderNotice();

  expect(screen.getByText(/You can read and comment\./)).toBeInTheDocument();
});

it("leads to First launch from Install one", async () => {
  await renderNotice();

  fireEvent.click(screen.getByRole("link", { name: "Install one" }));

  expect(await screen.findByText("First launch")).toBeInTheDocument();
});
