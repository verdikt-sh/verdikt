import type { Server } from "@repo/sdk";
import type { NotificationPermission } from "@repo/sdk/notification";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  CONNECTED_TO_NORTHWIND,
  preferencesShowing,
} from "~/__tests__/server-state";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { NotificationsContainer } from "~/features/settings/notifications.container";

const host = vi.hoisted(() => ({
  set: vi.fn<(choice: unknown) => Promise<null>>(),
  permission: vi.fn<() => Promise<{ permission: NotificationPermission }>>(),
  test: vi.fn<() => Promise<{ permission: NotificationPermission }>>(),
  openSystemSettings: vi.fn<() => Promise<null>>(),
  server: vi.fn<() => Promise<Server>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    preference: {
      get: () =>
        Promise.resolve({ ...preferencesShowing(null), notifyComments: false }),
      set: host.set,
    },
    server: { get: host.server },
    notification: {
      permission: host.permission,
      test: host.test,
      openSystemSettings: host.openSystemSettings,
    },
  });
});

beforeEach(() => {
  host.set.mockReset().mockResolvedValue(null);
  host.server.mockReset().mockResolvedValue(CONNECTED_TO_NORTHWIND);
  host.permission.mockReset().mockResolvedValue({ permission: "allowed" });
  host.test.mockReset().mockResolvedValue({ permission: "allowed" });
  host.openSystemSettings.mockReset().mockResolvedValue(null);
});

function renderNotifications(platform?: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationsContainer
        {...(platform === undefined ? {} : { platform })}
      />
      <ToasterMount />
    </QueryClientProvider>,
  );
}

it("shows one switch per notification kind and one for the sound, each with its saved value", async () => {
  renderNotifications();

  expect(
    await screen.findByRole("switch", { name: "Finished answering" }),
  ).toBeChecked();
  expect(screen.getByRole("switch", { name: "Needs you" })).toBeChecked();
  expect(screen.getByRole("switch", { name: "Comments" })).not.toBeChecked();
  expect(screen.getByRole("switch", { name: "Play a sound" })).toBeChecked();
});

it("groups the kinds, with those of an organization between the sessions and the delivery", async () => {
  renderNotifications();

  const organisation = await screen.findByRole("region", {
    name: "Organization",
  });
  expect(
    screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual(["Sessions", "Organization", "Delivery"]);
  for (const name of ["Comments", "Storage almost full"]) {
    expect(
      within(organisation).getByRole("switch", { name }),
    ).toBeInTheDocument();
  }
  expect(within(organisation).getAllByRole("switch")).toHaveLength(2);
});

it("leaves out what only an organization can tell when there is none", async () => {
  host.server.mockResolvedValue({ connections: [], shown: null });
  renderNotifications();

  await screen.findByRole("switch", { name: "Needs you" });
  expect(
    screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual(["Sessions", "Delivery"]);
  expect(
    screen.queryByRole("switch", { name: "Comments" }),
  ).not.toBeInTheDocument();
});

it("shows the kinds of the sessions when the organizations could not be read", async () => {
  host.server.mockRejectedValue(new Error("unread"));
  renderNotifications();

  expect(
    await screen.findByRole("switch", { name: "Needs you" }),
  ).toBeInTheDocument();
});

it("promises no silence while the system's Focus is on", async () => {
  renderNotifications();

  expect(
    await screen.findByRole("switch", { name: "Play a sound" }),
  ).toHaveAccessibleDescription("One sound when several arrive at once.");
  expect(screen.queryByText(/Focus/u)).not.toBeInTheDocument();
});

it("saves a switched kind", async () => {
  renderNotifications();

  fireEvent.click(await screen.findByRole("switch", { name: "Needs you" }));

  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledWith({
      name: "notifyNeedsYou",
      value: false,
    });
  });
});

it("saves whether a flow that fails or finishes is told", async () => {
  renderNotifications();

  const flows = await screen.findByRole("switch", {
    name: "Flow failed or finished",
  });
  expect(flows).toBeChecked();
  fireEvent.click(flows);

  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledWith({
      name: "notifyFlows",
      value: false,
    });
  });
});

it("saves the sound switch", async () => {
  renderNotifications();

  fireEvent.click(await screen.findByRole("switch", { name: "Play a sound" }));

  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledWith({
      name: "notificationSound",
      value: false,
    });
  });
});

it("puts a refused switch back and says the change was not saved", async () => {
  host.set.mockRejectedValueOnce(new Error("refused"));
  renderNotifications();

  fireEvent.click(await screen.findByRole("switch", { name: "Comments" }));

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "Comments" })).not.toBeChecked();
});

it("shows no warning while the system allows the notifications", async () => {
  renderNotifications();

  await screen.findByRole("switch", { name: "Play a sound" });
  await vi.waitFor(() => {
    expect(host.permission).toHaveBeenCalled();
  });
  expect(
    screen.queryByText("macOS blocks Verdikt's notifications."),
  ).not.toBeInTheDocument();
});

it("warns when macOS blocks the notifications and opens System Settings from the warning", async () => {
  host.permission.mockResolvedValue({ permission: "blocked" });
  renderNotifications();

  expect(
    await screen.findByText("macOS blocks Verdikt's notifications."),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Open System Settings →" }),
  );

  await vi.waitFor(() => {
    expect(host.openSystemSettings).toHaveBeenCalledOnce();
  });
});

it("sends a test notification and shows the permission it reports", async () => {
  host.test.mockResolvedValue({ permission: "blocked" });
  renderNotifications();

  fireEvent.click(
    await screen.findByRole("button", { name: "Send a test notification" }),
  );

  expect(
    await screen.findByText("macOS blocks Verdikt's notifications."),
  ).toBeInTheDocument();
  expect(host.test).toHaveBeenCalledOnce();
});

it("hides the warning once a test notification finds them allowed again", async () => {
  host.permission.mockResolvedValue({ permission: "blocked" });
  renderNotifications();
  await screen.findByText("macOS blocks Verdikt's notifications.");

  fireEvent.click(
    screen.getByRole("button", { name: "Send a test notification" }),
  );

  await vi.waitFor(() => {
    expect(
      screen.queryByText("macOS blocks Verdikt's notifications."),
    ).not.toBeInTheDocument();
  });
});

it("names the desktop rather than macOS on Linux, and offers no settings it cannot open", async () => {
  host.permission.mockResolvedValue({ permission: "blocked" });
  renderNotifications("linux");

  expect(
    await screen.findByText(
      "Your desktop shows none of Verdikt's notifications.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Open System Settings →" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/macOS/u)).not.toBeInTheDocument();
});

it("saves whether it tells of an organization running out of storage", async () => {
  renderNotifications();

  fireEvent.click(
    await screen.findByRole("switch", {
      name: "Storage almost full",
    }),
  );

  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledWith({
      name: "notifyStorage",
      value: false,
    });
  });
});
