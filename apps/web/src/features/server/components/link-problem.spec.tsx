import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  LinkProblem,
  type LinkProblemProps,
} from "~/features/server/components/link-problem";

function renderProblem(props: Partial<LinkProblemProps> = {}) {
  const handlers = {
    onDismiss: vi.fn(),
    onRetry: vi.fn(),
  };
  const root = createRootRoute();
  const join = createRoute({
    getParentRoute: () => root,
    path: "/join",
    component: () => (
      <LinkProblem
        state="used"
        kind="invitation"
        organisation="Northwind"
        server="verdikt.northwind.dev"
        reason={null}
        connected={false}
        retrying={false}
        {...handlers}
        {...props}
      />
    ),
  });
  const settings = createRoute({
    getParentRoute: () => root,
    path: "/settings/organizations",
    component: () => <p>Organizations settings</p>,
  });
  const app = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <p>The app</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([join, settings, app]),
    history: createMemoryHistory({ initialEntries: ["/join"] }),
  });
  render(<RouterProvider router={router} />);
  return handlers;
}

it("says an invitation was already used, and offers Settings", async () => {
  const { onDismiss } = renderProblem();

  expect(
    await screen.findByRole("heading", {
      name: "This invitation was already used",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "An invitation link works once. Ask an admin of Northwind for a new one. If you already created your password, connect with it in Settings › Organizations.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Continue solo" })).toHaveAttribute(
    "href",
    "/",
  );
  fireEvent.click(
    screen.getByRole("link", { name: "Open Settings › Organizations" }),
  );
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(await screen.findByText("Organizations settings")).toBeInTheDocument();
});

it("forgets the link and goes back to the app on Continue solo", async () => {
  const { onDismiss } = renderProblem();

  fireEvent.click(await screen.findByRole("link", { name: "Continue solo" }));

  expect(onDismiss).toHaveBeenCalledOnce();
  expect(await screen.findByText("The app")).toBeInTheDocument();
});

it("says your organization when it does not know the link's", async () => {
  renderProblem({ kind: "reset", organisation: "your organization" });

  expect(
    await screen.findByText(/Otherwise ask an admin of your organization/u),
  ).toBeInTheDocument();
});

it.each([
  {
    state: "used" as const,
    kind: "reset" as const,
    title: "This reset link was already used",
    text: "A reset link works once. If you already chose your new password, connect with it in Settings › Organizations. Otherwise ask an admin of Northwind for a new link.",
  },
  {
    state: "expired" as const,
    kind: "invitation" as const,
    title: "This invitation no longer works",
    text: "It expired or was cancelled. Ask an admin of Northwind for a new one.",
  },
  {
    state: "expired" as const,
    kind: "reset" as const,
    title: "This reset link no longer works",
    text: "It expired or was cancelled. Ask an admin of Northwind for a new one.",
  },
  {
    state: "unknown" as const,
    kind: "invitation" as const,
    title: "This link doesn't work",
    text: "verdikt.northwind.dev doesn't know this link. Ask an admin for a new one.",
  },
])(
  "words a $kind link that is $state",
  async ({ state, kind, title, text }) => {
    renderProblem({ state, kind });

    expect(
      await screen.findByRole("heading", { name: title }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        (_content, element) =>
          element?.tagName === "P" && element.textContent === text,
      ),
    ).toBeInTheDocument();
  },
);

it("offers to try again when the server could not be reached, and says the link still works", async () => {
  const { onRetry, onDismiss } = renderProblem({ state: "unreachable" });

  expect(
    await screen.findByRole("heading", {
      name: "Can't reach verdikt.northwind.dev.",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "Check your network, then try again. The link still works.",
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("link", { name: "Not now" }));
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(await screen.findByText("The app")).toBeInTheDocument();
});

it("says why the link cannot be opened, and greys Try again while it looks again", async () => {
  renderProblem({
    state: "refused",
    server: "the server",
    reason: "Too many attempts. Wait a moment, then try again.",
    retrying: true,
  });

  expect(
    await screen.findByRole("heading", { name: "Can't open this link" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText("Too many attempts. Wait a moment, then try again."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
});

it("brings a connected app back to Verdikt, without Settings", async () => {
  renderProblem({ connected: true });

  expect(
    await screen.findByRole("link", { name: "Back to Verdikt" }),
  ).toHaveAttribute("href", "/");
  expect(
    screen.queryByRole("link", { name: "Open Settings › Organizations" }),
  ).not.toBeInTheDocument();
});
