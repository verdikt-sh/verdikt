import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { NotSentLine } from "~/features/settings/components/not-sent-line";

it("sums up what is not sent, and leads to its page", async () => {
  const rootRoute = createRootRoute();
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/",
        component: () => (
          <NotSentLine
            title="Not sent"
            said="2 changes have not reached your team."
          />
        ),
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/settings/organization/not-sent",
        component: () => <p>What is not sent</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);

  expect(
    await screen.findByRole("group", { name: "Not sent" }),
  ).toHaveTextContent("2 changes have not reached your team.");
  fireEvent.click(screen.getByRole("link", { name: "See why" }));

  expect(await screen.findByText("What is not sent")).toBeInTheDocument();
});
