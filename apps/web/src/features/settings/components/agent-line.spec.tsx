import type { Agent } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { CLAUDE, CODEX } from "~/__tests__/agents";
import type { AgentLookup } from "~/api/agent.queries";
import { AgentLine } from "~/features/settings/components/agent-line";

const signIn = vi.hoisted(() => vi.fn<() => Promise<unknown>>());

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  return {
    orpc: createTanstackQueryUtils({ agentProvider: { signIn } }),
  };
});

async function renderLine(
  lookup: AgentLookup,
  {
    onCheckAgain = vi.fn(),
    agent = CLAUDE,
  }: { onCheckAgain?: () => void; agent?: Agent } = {},
) {
  const rootRoute = createRootRoute();
  const agents = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => (
      <AgentLine agent={agent} lookup={lookup} checkAgain={onCheckAgain} />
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
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByText(agent.label);
}

it("gives the version and the path of Claude Code, and checks again in place", async () => {
  const onCheckAgain = vi.fn();
  await renderLine(
    {
      status: "found",
      installation: {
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

it("says the agent is not on this device with what installs it, and checks again in place", async () => {
  const onCheckAgain = vi.fn();
  await renderLine({ status: "missing" }, { onCheckAgain });

  expect(screen.getByText("Not found on this device")).toBeInTheDocument();
  expect(screen.getByText(CLAUDE.installCommand)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  expect(onCheckAgain).toHaveBeenCalledOnce();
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

it("tells how to sign in to an agent that is signed out, and what it cannot do yet", async () => {
  signIn.mockResolvedValue({ state: "signed-out", command: "codex login" });
  await renderLine(
    {
      status: "found",
      installation: { path: "/usr/local/bin/codex", version: "0.150.0" },
    },
    { agent: CODEX },
  );

  expect(await screen.findByText("codex login")).toBeVisible();
  expect(
    screen.getByText(
      "It cannot open a task you picked up from someone else. It uses the one account it is signed in to.",
    ),
  ).toBeVisible();
});
