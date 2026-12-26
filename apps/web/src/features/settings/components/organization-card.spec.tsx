import type { ServerConnection } from "@repo/sdk";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AccountNameField } from "~/features/settings/components/account-name-field";
import { OrganizationCard } from "~/features/settings/components/organization-card";
import type { OrganizationSync } from "~/features/settings/lib/organization-sync";

const CONNECTION: ServerConnection = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: null },
  link: "reachable",
  incompatibility: null,
  copiesConversations: true,
  deletesConversations: true,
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

function renderCard({
  connection = CONNECTION,
  unreachable = false,
  retrying = false,
  paused = false,
  sync = SYNCED,
  onRetry = vi.fn(),
  onRename = vi.fn(),
}: {
  connection?: ServerConnection;
  unreachable?: boolean;
  retrying?: boolean;
  paused?: boolean;
  sync?: OrganizationSync;
  onRetry?: () => void;
  onRename?: (name: string) => void;
} = {}) {
  render(
    <OrganizationCard
      connection={connection}
      unreachable={unreachable}
      retrying={retrying}
      paused={paused}
      sync={sync}
      onRetry={onRetry}
      renderName={(name) => (
        <AccountNameField name={name} onRename={onRename} />
      )}
    />,
  );
  return { onRetry, onRename };
}

it("shows the organisation, the server and the account, with the role in words", () => {
  renderCard();

  expect(screen.getByText("Northwind")).toBeInTheDocument();
  expect(screen.getByText("N")).toBeInTheDocument();
  expect(screen.getByText("https://verdikt.northwind.dev")).toBeInTheDocument();
  expect(screen.getByText("alex@northwind.dev")).toBeInTheDocument();
  expect(screen.getByText("Member")).toBeInTheDocument();
});

it.each([
  ["owner", "Owner"],
  ["admin", "Admin"],
] as const)("calls the %s role %s", (role, label) => {
  renderCard({
    connection: { ...CONNECTION, account: { ...CONNECTION.account, role } },
  });

  expect(screen.getByText(label)).toBeInTheDocument();
});

it("says the server is connected while it answers, with nothing to click", () => {
  renderCard();

  const card = screen.getByLabelText("Organization");
  expect(within(card).queryByRole("button")).not.toBeInTheDocument();
  expect(within(card).getByText("Connected")).toBeInTheDocument();
  expect(within(card).queryByText("Uploading")).not.toBeInTheDocument();
  expect(within(card).queryByText("Unreachable")).not.toBeInTheDocument();
  expect(within(card).queryByText("Sync paused")).not.toBeInTheDocument();
});

it("says the server is unreachable, and retries on Retry", () => {
  const { onRetry } = renderCard({ unreachable: true });

  expect(screen.getByText("Unreachable")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  expect(onRetry).toHaveBeenCalledOnce();
});

it("greys Retry out while it retries", () => {
  renderCard({ unreachable: true, retrying: true });

  expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
});

it("says under the server that the versions differ, and that sync is paused, with nothing to click", () => {
  renderCard({ paused: true });

  const card = screen.getByLabelText("Organization");
  expect(
    within(card).getByText("The versions differ: see the banner above."),
  ).toBeInTheDocument();
  expect(within(card).getByText("Sync paused")).toBeInTheDocument();
  expect(within(card).queryByRole("button")).not.toBeInTheDocument();
});

it("says the server is unreachable rather than paused when both are true, and keeps saying the versions differ", () => {
  renderCard({ paused: true, unreachable: true });

  expect(screen.getByText("Unreachable")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  expect(screen.queryByText("Sync paused")).not.toBeInTheDocument();
  expect(
    screen.getByText("The versions differ: see the banner above."),
  ).toBeInTheDocument();
});

it("says the work is uploading instead of connected while it goes up", () => {
  renderCard({ sync: { ...SYNCED, uploading: true } });

  const card = screen.getByLabelText("Organization");
  expect(within(card).getByText("Uploading")).toBeInTheDocument();
  expect(within(card).queryByText("Connected")).not.toBeInTheDocument();
});

it.each([
  [{ paused: true }, "Sync paused"],
  [{ unreachable: true }, "Unreachable"],
])("puts %o before the upload", (state, label) => {
  renderCard({ ...state, sync: { ...SYNCED, uploading: true } });

  expect(screen.getByText(label)).toBeInTheDocument();
  expect(screen.queryByText("Uploading")).not.toBeInTheDocument();
});

it("counts the changes that wait while the versions differ", () => {
  renderCard({ paused: true, sync: { ...SYNCED, waiting: 3 } });

  expect(
    screen.getByText(
      "The versions differ: see the banner above. 3 changes wait on this device and go up once they match",
    ),
  ).toBeInTheDocument();
});

it("says when it last synced and what waits while the server is unreachable", () => {
  renderCard({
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
  renderCard({ unreachable: true, sync: { ...SYNCED, ...sync } });

  expect(screen.getByText(phrase)).toBeInTheDocument();
});

it("says nothing under the server while unreachable when nothing waits and it never synced", () => {
  renderCard({ unreachable: true });

  const card = screen.getByLabelText("Organization");
  expect(within(card).queryByText(/Last synced|wait/)).not.toBeInTheDocument();
});

it("says nothing of what waits while the server answers", () => {
  renderCard({
    sync: { ...SYNCED, waiting: 3, lastSyncedAt: NOW.toISOString() },
  });

  expect(screen.queryByText(/Last synced|wait/)).not.toBeInTheDocument();
});

const NAMED: ServerConnection = {
  ...CONNECTION,
  account: { ...CONNECTION.account, name: "Alex Martin" },
};

it("hides the name of the account while the server gives none", () => {
  renderCard();

  expect(
    screen.queryByRole("textbox", { name: "Your name" }),
  ).not.toBeInTheDocument();
});

it("renames the account when the name changes and the field is left", () => {
  const { onRename } = renderCard({ connection: NAMED });
  const field = screen.getByRole("textbox", { name: "Your name" });

  fireEvent.change(field, { target: { value: "  Alex M.  " } });
  fireEvent.blur(field);

  expect(onRename).toHaveBeenCalledExactlyOnceWith("Alex M.");
  expect(field).toHaveValue("Alex M.");
});

it.each([
  ["an empty name", "   "],
  ["the same name", "Alex Martin "],
])("keeps the name, without renaming, for %s", (_case, typed) => {
  const { onRename } = renderCard({ connection: NAMED });
  const field = screen.getByRole("textbox", { name: "Your name" });

  fireEvent.change(field, { target: { value: typed } });
  fireEvent.blur(field);

  expect(onRename).not.toHaveBeenCalled();
  expect(field).toHaveValue("Alex Martin");
});

it("puts the name back on Escape, without renaming", () => {
  const { onRename } = renderCard({ connection: NAMED });
  const field = screen.getByRole("textbox", { name: "Your name" });
  field.focus();

  fireEvent.change(field, { target: { value: "Someone else" } });
  fireEvent.keyDown(field, { key: "Escape" });

  expect(onRename).not.toHaveBeenCalled();
  expect(field).toHaveValue("Alex Martin");
});
