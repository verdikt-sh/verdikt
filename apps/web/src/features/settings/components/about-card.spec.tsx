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
import { RELEASES_URL } from "~/features/settings/components/updates-row";
import type { UpdateState } from "~/features/settings/hooks/use-update-state";

const FOUND: ClaudeCodeLookup = {
  status: "found",
  installation: { path: "/opt/homebrew/bin/claude", version: "2.4.1" },
};

type CardOptions = {
  onCheckAgain?: () => void;
  update?: UpdateState;
  onCheckNow?: () => void;
  onInstall?: () => void;
  onMove?: () => void;
};

const RELEASE = {
  version: "0.5.0",
  url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.5.0",
};

async function renderCard(
  claudeCode: ClaudeCodeLookup,
  options: CardOptions = {},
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
        onCheckAgain={options.onCheckAgain ?? vi.fn()}
        update={options.update ?? { status: "idle" }}
        onCheckNow={options.onCheckNow ?? vi.fn()}
        onInstall={options.onInstall ?? vi.fn()}
        onMove={options.onMove ?? vi.fn()}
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
    screen.getByText("Verdikt looks for a newer release once a day."),
  ).toBeInTheDocument();
  expect(
    screen.getByText("MIT. Verdikt runs on your own Claude subscription."),
  ).toBeInTheDocument();
});

it("lists Claude Code first, with its version and path, and checks again in place", async () => {
  const onCheckAgain = vi.fn();
  await renderCard(FOUND, { onCheckAgain });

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
  await renderCard({ status: "missing" }, { onCheckAgain });

  expect(screen.getByText("Not found on this device")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("link", { name: "Check again" }));
  expect(await screen.findByText("First launch")).toBeInTheDocument();
  expect(onCheckAgain).not.toHaveBeenCalled();
});

it("says the search failed, and lets it be asked again in place", async () => {
  const onCheckAgain = vi.fn();
  await renderCard({ status: "failed" }, { onCheckAgain });

  expect(
    screen.getByText("Verdikt could not look for Claude Code."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  expect(onCheckAgain).toHaveBeenCalledOnce();
});

it("checks for updates now from the Updates row", async () => {
  const onCheckNow = vi.fn();
  await renderCard(FOUND, { update: { status: "idle" }, onCheckNow });

  fireEvent.click(screen.getByRole("button", { name: "Check now" }));

  expect(onCheckNow).toHaveBeenCalledOnce();
});

it.each([
  [{ status: "checking" }, "Looking for a newer release…"],
  [{ status: "current" }, "Verdikt is up to date."],
  [
    { status: "unread" },
    "The releases on GitHub could not be read. Check again later.",
  ],
  [
    { status: "failed" },
    "The releases on GitHub could not be read. Check again later.",
  ],
  [{ status: "unchecked" }, "This build does not look for updates."],
  [{ status: "newer", ...RELEASE }, "Verdikt 0.5.0 is out"],
  [{ status: "downloading", ...RELEASE }, "Downloading Verdikt 0.5.0…"],
] as const)("says where updates stand for %o", async (update, text) => {
  await renderCard(FOUND, { update });

  expect(screen.getByText(text)).toBeInTheDocument();
});

it("keeps Check now unavailable while it checks", async () => {
  await renderCard(FOUND, { update: { status: "checking" } });

  expect(screen.getByRole("button", { name: "Check now" })).toBeDisabled();
});

it("restarts to update once the newer release is ready", async () => {
  const onInstall = vi.fn();
  await renderCard(FOUND, {
    update: { status: "ready", ...RELEASE },
    onInstall,
  });

  expect(screen.getByText("Verdikt 0.5.0 is ready")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Restart to update" }));
  expect(onInstall).toHaveBeenCalledOnce();
});

it("offers the move to Applications when updates in place are blocked", async () => {
  const onMove = vi.fn();
  await renderCard(FOUND, {
    update: { status: "outside-applications", ...RELEASE },
    onMove,
  });

  expect(screen.getByText("Verdikt 0.5.0 is out")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Move to Applications" }));
  expect(onMove).toHaveBeenCalledOnce();
});

it.each([
  [{ status: "newer", ...RELEASE } as const, RELEASE.url],
  [{ status: "current" } as const, RELEASES_URL],
])("opens the release notes for %o", async (update, url) => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  await renderCard(FOUND, { update });

  fireEvent.click(screen.getByRole("button", { name: "Release notes" }));

  expect(open).toHaveBeenCalledWith(url, "_blank", "noopener");
  open.mockRestore();
});
