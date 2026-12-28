import type { ServerConnection } from "@repo/sdk";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ServerLine } from "~/features/settings/components/server-line";
import type { OrganizationSync } from "~/features/settings/lib/organization-sync";

const SERVER: ServerConnection["server"] = {
  origin: "https://verdikt.northwind.dev",
  host: "verdikt.northwind.dev",
};

const SYNCED: OrganizationSync = {
  uploading: false,
  waiting: 0,
  lastSyncedAt: null,
};

const NOW = new Date("2026-11-23T10:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

function renderLine({
  unreachable = false,
  retrying = false,
  paused = false,
  sync = SYNCED,
  live = true,
  onRetry = vi.fn(),
}: {
  unreachable?: boolean;
  retrying?: boolean;
  paused?: boolean;
  sync?: OrganizationSync;
  live?: boolean;
  onRetry?: () => void;
} = {}) {
  render(
    <ServerLine
      server={SERVER}
      unreachable={unreachable}
      retrying={retrying}
      paused={paused}
      sync={sync}
      live={live}
      onRetry={onRetry}
    />,
  );
  return { onRetry };
}

it("says the live updates are off, and that changes still arrive", () => {
  renderLine({ live: false });

  expect(screen.getByText("Live updates off")).toBeInTheDocument();
  expect(
    screen.getByText(/changes still arrive, about every two minutes/u),
  ).toBeInTheDocument();
});

it("says the server is unreachable rather than its live updates off", () => {
  renderLine({ live: false, unreachable: true });

  expect(screen.queryByText("Live updates off")).not.toBeInTheDocument();
});

it("shows the address of the server", () => {
  renderLine();

  expect(screen.getByText("https://verdikt.northwind.dev")).toBeInTheDocument();
});

it("says the server is connected while it answers, with nothing to click", () => {
  renderLine();

  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByText("Connected")).toBeInTheDocument();
  expect(screen.queryByText("Uploading")).not.toBeInTheDocument();
  expect(screen.queryByText("Unreachable")).not.toBeInTheDocument();
  expect(screen.queryByText("Sync paused")).not.toBeInTheDocument();
});

it("says the server is unreachable, and retries on Retry", () => {
  const { onRetry } = renderLine({ unreachable: true });

  expect(screen.getByText("Unreachable")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  expect(onRetry).toHaveBeenCalledOnce();
});

it("greys Retry out while it retries", () => {
  renderLine({ unreachable: true, retrying: true });

  expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
});

it("says under the server that the versions differ, and that sync is paused, with nothing to click", () => {
  renderLine({ paused: true });

  expect(
    screen.getByText("The versions differ: see the banner above."),
  ).toBeInTheDocument();
  expect(screen.getByText("Sync paused")).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("says the server is unreachable rather than paused when both are true, and keeps saying the versions differ", () => {
  renderLine({ paused: true, unreachable: true });

  expect(screen.getByText("Unreachable")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  expect(screen.queryByText("Sync paused")).not.toBeInTheDocument();
  expect(
    screen.getByText("The versions differ: see the banner above."),
  ).toBeInTheDocument();
});

it("says the work is uploading instead of connected while it goes up", () => {
  renderLine({ sync: { ...SYNCED, uploading: true } });

  expect(screen.getByText("Uploading")).toBeInTheDocument();
  expect(screen.queryByText("Connected")).not.toBeInTheDocument();
});

it.each([
  [{ paused: true }, "Sync paused"],
  [{ unreachable: true }, "Unreachable"],
])("puts %o before the upload", (state, label) => {
  renderLine({ ...state, sync: { ...SYNCED, uploading: true } });

  expect(screen.getByText(label)).toBeInTheDocument();
  expect(screen.queryByText("Uploading")).not.toBeInTheDocument();
});

it("counts the changes that wait while the versions differ", () => {
  renderLine({ paused: true, sync: { ...SYNCED, waiting: 3 } });

  expect(
    screen.getByText(
      "The versions differ: see the banner above. 3 changes wait on this device and go up once they match",
    ),
  ).toBeInTheDocument();
});

it("says when it last synced and what waits while the server is unreachable", () => {
  renderLine({
    unreachable: true,
    sync: { ...SYNCED, waiting: 3, lastSyncedAt: "2026-11-23T09:56:00.000Z" },
  });

  expect(
    screen.getByText(
      "Last synced 4m ago · 3 changes wait on this device and go up when it answers",
    ),
  ).toBeInTheDocument();
});

it.each([
  [
    { waiting: 1, lastSyncedAt: null },
    "1 change waits on this device and goes up when it answers",
  ],
  [
    { waiting: 0, lastSyncedAt: "2026-11-23T09:56:00.000Z" },
    "Last synced 4m ago",
  ],
  [{ waiting: 0, lastSyncedAt: "2026-11-23T09:59:30.000Z" }, "Last synced now"],
  [
    { waiting: 0, lastSyncedAt: "2026-11-22T08:00:00.000Z" },
    "Last synced yesterday",
  ],
])("leaves out what it does not know while unreachable: %o", (sync, phrase) => {
  renderLine({ unreachable: true, sync: { ...SYNCED, ...sync } });

  expect(screen.getByText(phrase)).toBeInTheDocument();
});

it("says nothing under the server while unreachable when nothing waits and it never synced", () => {
  renderLine({ unreachable: true });

  expect(screen.queryByText(/Last synced|wait/)).not.toBeInTheDocument();
});

it("says nothing of what waits while the server answers", () => {
  renderLine({
    sync: { ...SYNCED, waiting: 3, lastSyncedAt: NOW.toISOString() },
  });

  expect(screen.queryByText(/Last synced|wait/)).not.toBeInTheDocument();
});
