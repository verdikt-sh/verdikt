import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { ClaudeCodeLookup } from "~/api/claude-code.queries";
import { ClaudeCodeLine } from "~/features/settings/components/claude-code-line";

async function renderLine(
  claudeCode: ClaudeCodeLookup,
  { onCheckAgain = vi.fn() }: { onCheckAgain?: () => void } = {},
) {
  const rootRoute = createRootRoute();
  const agents = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => (
      <ClaudeCodeLine claudeCode={claudeCode} onCheckAgain={onCheckAgain} />
    ),
  });
  const firstLaunch = createRoute({
    getParentRoute: () => rootRoute,
    path: "/first-launch",
    component: () => <p>First launch</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([agents, firstLaunch]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByText("Claude Code");
}

it("gives the version and the path of Claude Code, and checks again in place", async () => {
  const onCheckAgain = vi.fn();
  await renderLine(
    {
      status: "found",
      installation: {
        agent: "Claude",
        path: "/opt/homebrew/bin/claude",
        version: "2.4.1",
      },
    },
    { onCheckAgain },
  );

  expect(
    screen.getByText("2.4.1 · /opt/homebrew/bin/claude"),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  expect(onCheckAgain).toHaveBeenCalledOnce();
});

it("shows the path alone when Claude Code gave no version", async () => {
  await renderLine({
    status: "found",
    installation: {
      agent: "Claude",
      path: "/opt/homebrew/bin/claude",
      version: null,
    },
  });

  expect(screen.getByText("/opt/homebrew/bin/claude")).toBeInTheDocument();
});

it("says it is looking, with Check again unavailable", async () => {
  await renderLine({ status: "checking" });

  expect(screen.getByText("Looking for Claude Code…")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check again" })).toBeDisabled();
});

it("says Claude Code is not on this device, and Check again leads to First launch", async () => {
  const onCheckAgain = vi.fn();
  await renderLine({ status: "missing" }, { onCheckAgain });

  expect(screen.getByText("Not found on this device")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("link", { name: "Check again" }));
  expect(await screen.findByText("First launch")).toBeInTheDocument();
  expect(onCheckAgain).not.toHaveBeenCalled();
});

it("says the search failed, and lets it be asked again in place", async () => {
  const onCheckAgain = vi.fn();
  await renderLine({ status: "failed" }, { onCheckAgain });

  expect(
    screen.getByText("Verdikt could not look for Claude Code."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  expect(onCheckAgain).toHaveBeenCalledOnce();
});
