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
import { AboutCard } from "~/features/settings/components/about-card";

const FOUND: ClaudeCodeLookup = {
  status: "found",
  installation: { path: "/opt/homebrew/bin/claude", version: "2.4.1" },
};

async function renderCard(
  claudeCode: ClaudeCodeLookup,
  onCheckAgain: () => void = vi.fn(),
) {
  const rootRoute = createRootRoute();
  const about = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => (
      <AboutCard
        version="0.4.2"
        channel="beta"
        claudeCode={claudeCode}
        onCheckAgain={onCheckAgain}
      />
    ),
  });
  const firstLaunch = createRoute({
    getParentRoute: () => rootRoute,
    path: "/first-launch",
    component: () => <p>First launch</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([about, firstLaunch]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByText("Verdikt");
}

it("names the app, its version and its release channel", async () => {
  await renderCard(FOUND);

  expect(screen.getByText("Version 0.4.2 · beta channel")).toBeInTheDocument();
});

it("says how updates arrive and under which licence the app ships", async () => {
  await renderCard(FOUND);

  expect(
    screen.getByText(
      "Download new versions from GitHub. Automatic updates arrive with signing.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText("MIT. Verdikt runs on your own Claude subscription."),
  ).toBeInTheDocument();
});

it("lists Claude Code first, with its version and path, and checks again in place", async () => {
  const onCheckAgain = vi.fn();
  await renderCard(FOUND, onCheckAgain);

  expect(
    screen
      .getAllByText(/^(Claude Code|Updates|Licence)$/)
      .map((title) => title.textContent),
  ).toEqual(["Claude Code", "Updates", "Licence"]);
  expect(
    screen.getByText("2.4.1 · /opt/homebrew/bin/claude"),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  expect(onCheckAgain).toHaveBeenCalledOnce();
});

it("shows the path alone when Claude Code gave no version", async () => {
  await renderCard({
    status: "found",
    installation: { path: "/opt/homebrew/bin/claude", version: null },
  });

  expect(screen.getByText("/opt/homebrew/bin/claude")).toBeInTheDocument();
});

it("says it is looking, with Check again unavailable", async () => {
  await renderCard({ status: "checking" });

  expect(screen.getByText("Looking for Claude Code…")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check again" })).toBeDisabled();
});

it("says Claude Code is not on this device, and Check again leads to First launch", async () => {
  const onCheckAgain = vi.fn();
  await renderCard({ status: "missing" }, onCheckAgain);

  expect(screen.getByText("Not found on this device")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("link", { name: "Check again" }));
  expect(await screen.findByText("First launch")).toBeInTheDocument();
  expect(onCheckAgain).not.toHaveBeenCalled();
});

it("says the search failed, and lets it be asked again in place", async () => {
  const onCheckAgain = vi.fn();
  await renderCard({ status: "failed" }, onCheckAgain);

  expect(
    screen.getByText("Verdikt could not look for Claude Code."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  expect(onCheckAgain).toHaveBeenCalledOnce();
});
