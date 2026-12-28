import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { AGENTS, CLAUDE, CODEX } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import type { AgentLookup } from "~/api/agent.queries";
import { TooltipProvider } from "~/components/ui/tooltip";
import { FirstLaunchCard } from "~/features/first-launch/components/first-launch-card";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

type CardHandlers = {
  onCheckAgain?: () => void;
  onEnter?: () => void;
  codex?: AgentLookup;
};

async function renderCard(
  lookup: AgentLookup,
  {
    onCheckAgain = vi.fn(),
    onEnter = vi.fn(),
    codex = lookup,
  }: CardHandlers = {},
) {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <Outlet />
      </TooltipProvider>
    ),
  });
  const firstLaunch = createRoute({
    getParentRoute: () => rootRoute,
    path: "/first-launch",
    component: () => (
      <FirstLaunchCard
        agents={AGENTS.map((agent) => ({
          agent,
          lookup: agent === CODEX ? codex : lookup,
          checkAgain: vi.fn(),
        }))}
        onCheckAgain={onCheckAgain}
        onCopied={vi.fn()}
        onEnter={onEnter}
      />
    ),
  });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <p>The app</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([firstLaunch, app]),
    history: createMemoryHistory({ initialEntries: ["/first-launch"] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findAllByRole("status");
}

it("says it is looking, with both ways out unavailable", async () => {
  await renderCard({ status: "checking" });

  expect(screen.getByRole("status")).toHaveTextContent(
    "Looking for your coding agents…",
  );
  expect(
    screen.getByText("In your PATH and the usual install folders"),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check again" })).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Continue without agents" }),
  ).toBeDisabled();
});

it("keeps looking when the search failed, under the banner that restarts it", async () => {
  await renderCard({ status: "failed" });

  expect(screen.getByRole("status")).toHaveTextContent(
    "Looking for your coding agents…",
  );
  expect(screen.getByRole("button", { name: "Check again" })).toBeDisabled();
});

it("names the version and the path found, and opens Verdikt with ⌘↵ shown", async () => {
  const onEnter = vi.fn();
  await renderCard(
    {
      status: "found",
      installation: {
        path: "/opt/homebrew/bin/claude",
        version: "2.4.1",
      },
    },
    { onEnter },
  );

  expect(screen.getAllByRole("status").map((line) => line.textContent)).toEqual(
    ["Claude Code 2.4.1", "Codex 2.4.1"],
  );
  expect(screen.getAllByText("/opt/homebrew/bin/claude")).toHaveLength(2);
  const open = screen.getByRole("link", { name: /Open Verdikt/ });
  expect(open).toHaveTextContent("⌘↵");

  fireEvent.click(open);

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(onEnter).toHaveBeenCalledOnce();
});

it("names Open Verdikt and its keys in a tooltip, with the keys in the button's colour", async () => {
  await renderCard(
    {
      status: "found",
      installation: { path: "/opt/homebrew/bin/claude", version: "2.4.1" },
    },
    { codex: { status: "missing" } },
  );
  const open = screen.getByRole("link", { name: /Open Verdikt/ });

  for (const key of ["⌘", "↵"]) {
    expect(within(open).getByText(key)).toHaveAttribute(
      "data-tone",
      "on-primary",
    );
  }
  fireEvent.focus(open);

  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "Open Verdikt⌘↵",
  );
});

it("says Claude Code alone when it gave no version", async () => {
  await renderCard(
    {
      status: "found",
      installation: { path: "/opt/homebrew/bin/claude", version: null },
    },
    { codex: { status: "missing" } },
  );

  expect(screen.getByRole("status")).toHaveTextContent(/^Claude Code$/);
});

it("gives the install command when Claude Code is missing, and checks again", async () => {
  const onCheckAgain = vi.fn();
  await renderCard({ status: "missing" }, { onCheckAgain });

  expect(
    screen.getAllByRole("status").map(({ textContent }) => textContent),
  ).toEqual(["Claude Code is not installed", "Codex is not installed"]);
  expect(screen.getByText(CLAUDE.installCommand)).toBeInTheDocument();
  expect(screen.getByText(CODEX.installCommand)).toBeInTheDocument();
  expect(
    screen.getByText(
      "Without a coding agent you can still read and comment on documents.",
    ),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Check again" }));

  expect(onCheckAgain).toHaveBeenCalledOnce();
});

it("goes on into the app without agents", async () => {
  const onEnter = vi.fn();
  await renderCard({ status: "missing" }, { onEnter });

  fireEvent.click(
    screen.getByRole("link", { name: "Continue without agents" }),
  );

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(onEnter).toHaveBeenCalledOnce();
});

it("opens the app with Codex alone, and leaves out what is not installed", async () => {
  await renderCard(
    { status: "missing" },
    {
      codex: {
        status: "found",
        installation: { path: "/opt/homebrew/bin/codex", version: "0.154.0" },
      },
    },
  );

  expect(screen.getByRole("status")).toHaveTextContent(/^Codex 0\.154\.0$/);
  expect(screen.getByRole("link", { name: /Open Verdikt/ })).toBeVisible();
});

it("opens the app while another agent is still looked for", async () => {
  await renderCard(
    {
      status: "found",
      installation: { path: "/opt/homebrew/bin/claude", version: "2.4.1" },
    },
    { codex: { status: "checking" } },
  );

  expect(screen.getByRole("link", { name: /Open Verdikt/ })).toBeVisible();
});
