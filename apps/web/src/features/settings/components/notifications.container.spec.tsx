import type { Server } from "@repo/sdk";
import type {
  AddNotifierToolInput,
  ChooseNotificationEventInput,
  NotificationPermission,
  NotificationPlaces,
} from "@repo/sdk/notification";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  notificationPlaces,
  notifierTool,
  offeredNotifier,
} from "~/__tests__/notifiers";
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
  places: vi.fn<() => Promise<NotificationPlaces>>(),
  choose: vi.fn<(input: ChooseNotificationEventInput) => Promise<null>>(),
  addTool:
    vi.fn<
      (input: AddNotifierToolInput) => Promise<{ outcome: "added" | "changed" }>
    >(),
  testTool: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    preference: {
      get: () => Promise.resolve(preferencesShowing(null)),
      set: host.set,
    },
    server: { get: host.server },
    notification: {
      permission: host.permission,
      test: host.test,
      openSystemSettings: host.openSystemSettings,
      places: host.places,
      choose: host.choose,
      addTool: host.addTool,
      testTool: host.testTool,
    },
  });
});

const WITH_PHONE = notificationPlaces({ tools: [notifierTool()] });

beforeEach(() => {
  host.set.mockReset().mockResolvedValue(null);
  host.server.mockReset().mockResolvedValue(CONNECTED_TO_NORTHWIND);
  host.permission.mockReset().mockResolvedValue({ permission: "allowed" });
  host.test.mockReset().mockResolvedValue({ permission: "allowed" });
  host.openSystemSettings.mockReset().mockResolvedValue(null);
  host.places.mockReset().mockResolvedValue(notificationPlaces());
  host.choose.mockReset().mockResolvedValue(null);
  host.addTool.mockReset().mockResolvedValue({ outcome: "added" });
  host.testTool.mockReset().mockResolvedValue(null);
});

function renderNotifications(platform?: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/",
        component: () => (
          <NotificationsContainer
            {...(platform === undefined ? {} : { platform })}
          />
        ),
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/flows/tools/new",
        component: () => <p>The new tool</p>,
      }),
    ]),
    history: createMemoryHistory(),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <ToasterMount />
    </QueryClientProvider>,
  );
  return { location: () => router.state.location };
}

function groupTitles(): (string | null)[] {
  return screen
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);
}

it("shows one switch per event with no tool, each with its saved value", async () => {
  renderNotifications();

  expect(
    await screen.findByRole("switch", { name: "An agent asks" }),
  ).toBeChecked();
  expect(screen.getByRole("switch", { name: "A flow failed" })).toBeChecked();
  expect(
    screen.getByRole("switch", { name: "A flow finished" }),
  ).not.toBeChecked();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});

it("groups the events, with those of an organization before what is of this Mac", async () => {
  renderNotifications();

  const organisation = await screen.findByRole("region", {
    name: "Organization",
  });
  expect(groupTitles()).toEqual([
    "Where they go",
    "Needs you",
    "Went wrong",
    "Done",
    "Organization",
    "On this Mac",
  ]);
  expect(
    within(organisation).getByRole("switch", { name: "Comments" }),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("switch")).toHaveLength(21);
});

it("leaves out what only an organization can tell when there is none", async () => {
  host.server.mockResolvedValue({ connections: [], shown: null });
  renderNotifications();

  await screen.findByRole("switch", { name: "An agent asks" });
  expect(groupTitles()).not.toContain("Organization");
  expect(
    screen.queryByRole("switch", { name: "Comments" }),
  ).not.toBeInTheDocument();
});

it("shows the other events when the organizations could not be read", async () => {
  host.server.mockRejectedValue(new Error("unread"));
  renderNotifications();

  expect(
    await screen.findByRole("switch", { name: "An agent asks" }),
  ).toBeInTheDocument();
});

it("keeps what is of this Mac when the places could not be read", async () => {
  host.places.mockRejectedValue(new Error("unread"));
  renderNotifications();

  expect(
    await screen.findByText("Where your notifications go could not be loaded."),
  ).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "Play a sound" })).toBeChecked();
});

it("saves a switched event for this Mac", async () => {
  renderNotifications();

  fireEvent.click(await screen.findByRole("switch", { name: "An agent asks" }));

  await vi.waitFor(() => {
    expect(host.choose).toHaveBeenCalledWith({
      tool: null,
      event: "agent-ask",
      isOn: false,
    });
  });
});

it("puts a refused switch back and says the change was not saved", async () => {
  host.choose.mockRejectedValueOnce(new Error("refused"));
  renderNotifications();

  fireEvent.click(await screen.findByRole("switch", { name: "An agent asks" }));

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "An agent asks" })).toBeChecked();
});

it("shows a checkbox per place once a tool gets notifications, and saves the one of the tool", async () => {
  host.places.mockResolvedValue(WITH_PHONE);
  host.choose.mockReturnValue(new Promise(() => undefined));
  renderNotifications();

  const phone = await screen.findByRole("checkbox", {
    name: "A flow failed phone/notify",
  });
  expect(phone).not.toBeChecked();
  expect(
    screen.getByRole("checkbox", { name: "A flow failed This Mac" }),
  ).toBeChecked();
  fireEvent.click(phone);

  await vi.waitFor(() => {
    expect(phone).toBeChecked();
  });
  expect(host.choose).toHaveBeenCalledWith({
    tool: "phone/notify",
    event: "flow-failed",
    isOn: true,
  });
});

it("keeps the second of two quick choices when the first is refused", async () => {
  host.places.mockResolvedValue(WITH_PHONE);
  const first = Promise.withResolvers<null>();
  host.choose
    .mockReturnValueOnce(first.promise)
    .mockReturnValue(new Promise(() => undefined));
  renderNotifications();
  const failed = await screen.findByRole("checkbox", {
    name: "A flow failed phone/notify",
  });
  const finished = screen.getByRole("checkbox", {
    name: "A flow finished phone/notify",
  });

  fireEvent.click(failed);
  fireEvent.click(finished);
  await vi.waitFor(() => {
    expect(failed).toBeChecked();
    expect(finished).toBeChecked();
  });
  first.reject(new Error("refused"));

  await vi.waitFor(() => {
    expect(failed).not.toBeChecked();
  });
  expect(finished).toBeChecked();
});

it("says what keeps a tool from sending, with the way out", async () => {
  host.places.mockResolvedValue(
    notificationPlaces({
      tools: [
        notifierTool({
          name: "phone/changed",
          found: offeredNotifier({ trust: "changed" }),
        }),
        notifierTool({ name: "phone/gone", found: null }),
        notifierTool({
          name: "phone/failed",
          found: offeredNotifier({ secrets: ["PHONE_TOKEN"] }),
          lastFailure: {
            at: "2026-12-01T10:00:00.000Z",
            reason: "token refused.",
            isTest: false,
          },
        }),
      ],
    }),
  );
  renderNotifications();

  expect(
    await screen.findByText(
      "Its script changed since you trusted it. Until you review it, This Mac gets its notifications.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Review phone/changed" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Gone")).toBeInTheDocument();
  expect(screen.getByText("token refused")).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Change the secret" }),
  ).toBeInTheDocument();
});

it("sends a test to a tool and says it waits for the answer there", async () => {
  host.places.mockResolvedValue(WITH_PHONE);
  renderNotifications();

  fireEvent.click(
    await screen.findByRole("button", { name: "Send a test to phone/notify" }),
  );

  expect(
    await screen.findByText("Test sent to phone/notify"),
  ).toBeInTheDocument();
  expect(host.testTool).toHaveBeenCalledWith({ name: "phone/notify" });
});

it("adds a tool with the version it showed, then shows it among the places", async () => {
  host.places.mockResolvedValue(
    notificationPlaces({
      offered: [offeredNotifier({ trust: "new", fingerprint: "shown" })],
    }),
  );
  renderNotifications();
  fireEvent.click(await screen.findByRole("button", { name: "Add a tool" }));
  expect(
    await screen.findByText("Adding it trusts its script as it is now."),
  ).toBeInTheDocument();

  host.places.mockResolvedValue(WITH_PHONE);
  fireEvent.click(screen.getByRole("button", { name: "Add phone/notify" }));

  expect(
    await screen.findByRole("checkbox", { name: "An agent asks phone/notify" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.addTool).toHaveBeenCalledWith({
    name: "phone/notify",
    fingerprint: "shown",
  });
});

it("adds nothing when the script changed meanwhile, and offers to read it", async () => {
  host.addTool.mockResolvedValue({ outcome: "changed" });
  host.places.mockResolvedValue(
    notificationPlaces({ offered: [offeredNotifier()] }),
  );
  renderNotifications();
  fireEvent.click(await screen.findByRole("button", { name: "Add a tool" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Add phone/notify" }),
  );

  expect(
    await screen.findByRole("link", { name: "Review phone/notify" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("starts a new notifier tool from the dialog", async () => {
  const { location } = renderNotifications();
  fireEvent.click(await screen.findByRole("button", { name: "Add a tool" }));
  fireEvent.click(
    await screen.findByRole("link", { name: "Start a new tool" }),
  );

  expect(await screen.findByText("The new tool")).toBeInTheDocument();
  expect(location().search).toEqual({ where: "personal", notifier: true });
});

it("saves whether this Mac stays awake", async () => {
  renderNotifications();

  const awake = await screen.findByRole("switch", {
    name: "Keep this Mac awake while a task works",
  });
  expect(awake).not.toBeChecked();
  fireEvent.click(awake);

  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledWith({ name: "keepAwake", value: true });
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
    await screen.findByRole("button", { name: "Send a test to This Mac" }),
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
    screen.getByRole("button", { name: "Send a test to This Mac" }),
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
