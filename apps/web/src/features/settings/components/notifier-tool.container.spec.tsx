import type { RepoList, SecretOverview, ToolDetail } from "@repo/sdk";
import type {
  ChangeNotifierToolInput,
  NotificationPlaces,
  SentNotification,
} from "@repo/sdk/notification";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  notificationPlaces,
  notifierTool,
  offeredNotifier,
  sentNotification,
} from "~/__tests__/notifiers";
import { toolDetail, toolRepoId, toolSummary } from "~/__tests__/tools";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { NotifierToolContainer } from "~/features/settings/notifier-tool.container";

const host = vi.hoisted(() => ({
  places: vi.fn<() => Promise<NotificationPlaces>>(),
  changeTool: vi.fn<(input: ChangeNotifierToolInput) => Promise<null>>(),
  removeTool: vi.fn<(input: unknown) => Promise<null>>(),
  testTool: vi.fn<(input: unknown) => Promise<null>>(),
  sent: vi.fn<() => Promise<{ sent: SentNotification[] }>>(),
  get: vi.fn<() => Promise<ToolDetail | null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    notification: {
      places: host.places,
      changeTool: host.changeTool,
      removeTool: host.removeTool,
      testTool: host.testTool,
      sent: host.sent,
    },
    tool: { get: host.get },
    flowSecret: { list: () => Promise.resolve(SECRETS) },
    repo: { list: () => Promise.resolve(REPOS) },
    server: { get: () => Promise.resolve({ connections: [], shown: null }) },
  });
});

const PLATFORM = toolRepoId("platform");

const WEBSITE = toolRepoId("website");

const REPOS: RepoList = {
  repos: [
    { id: PLATFORM, name: "platform" },
    { id: WEBSITE, name: "website" },
  ].map((repo) => ({
    ...repo,
    firstName: "ada",
    root: `/code/${repo.name}`,
    startBranch: null,
  })),
};

const SECRETS: SecretOverview = {
  place: "keychain",
  fileOffered: false,
  file: "",
  unreadable: false,
  kept: [],
  shell: [],
  flows: [],
  tools: ["phone/notify"],
  shortest: 8,
};

beforeEach(() => {
  host.places
    .mockReset()
    .mockResolvedValue(notificationPlaces({ tools: [notifierTool()] }));
  host.changeTool.mockReset().mockResolvedValue(null);
  host.removeTool.mockReset().mockResolvedValue(null);
  host.testTool.mockReset().mockResolvedValue(null);
  host.sent.mockReset().mockResolvedValue({ sent: [] });
  host.get
    .mockReset()
    .mockResolvedValue(toolDetail(toolSummary({ name: "phone/notify" })));
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open() {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/settings/notifications/tools/$",
        component: NotifierToolContainer,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/settings/notifications",
        component: () => <p>All the places</p>,
      }),
    ]),
    history: createMemoryHistory({
      initialEntries: ["/settings/notifications/tools/phone/notify"],
    }),
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
      <ToasterMount />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

it("counts the events it gets among those shown", async () => {
  open();

  expect(await screen.findByText("1 of 15.")).toBeInTheDocument();
});

it("sends always once asked to, and goes back when the host refuses", async () => {
  const answer = Promise.withResolvers<null>();
  host.changeTool.mockReturnValue(answer.promise);
  const user = open();
  const always = await screen.findByRole("radio", { name: "Always" });
  expect(always).not.toBeChecked();

  await user.click(always);
  await vi.waitFor(() => {
    expect(always).toBeChecked();
  });
  expect(host.changeTool).toHaveBeenCalledWith({
    name: "phone/notify",
    settings: { sends: "always" },
  });
  answer.reject(new Error("refused"));

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(always).not.toBeChecked();
});

it("mutes two repositories one after the other without losing the first", async () => {
  let places = notificationPlaces({ tools: [notifierTool()] });
  host.places.mockImplementation(() => Promise.resolve(places));
  host.changeTool.mockImplementation(({ settings }) => {
    places = notificationPlaces({
      tools: [notifierTool({ mutedRepos: settings.mutedRepos ?? [] })],
    });
    return Promise.resolve(null);
  });
  const user = open();
  await user.click(
    await screen.findByRole("button", {
      name: "Repositories: All repositories",
    }),
  );
  await user.click(screen.getByRole("menuitemcheckbox", { name: "platform" }));
  await user.click(screen.getByRole("menuitemcheckbox", { name: "website" }));

  await vi.waitFor(() => {
    expect(host.changeTool).toHaveBeenLastCalledWith({
      name: "phone/notify",
      settings: { mutedRepos: [PLATFORM, WEBSITE] },
    });
  });
  await user.keyboard("{Escape}");
  expect(
    await screen.findByRole("button", { name: "Repositories: No repository" }),
  ).toBeInTheDocument();
});

it("lets a tool answer only what its header can bring back", async () => {
  const user = open();
  const choose = await screen.findByRole("switch", {
    name: "Approve or choose",
  });
  expect(choose).toBeChecked();
  const reply = screen.getByRole("switch", { name: "Reply to an agent" });
  expect(reply).toBeDisabled();
  expect(reply).toHaveAccessibleDescription(
    "This tool cannot: its header needs a can_reply input and a reply output.",
  );

  await user.click(choose);
  await vi.waitFor(() => {
    expect(host.changeTool).toHaveBeenCalledWith({
      name: "phone/notify",
      settings: { answers: false },
    });
  });
});

it("says how each notification ended", async () => {
  host.sent.mockResolvedValue({
    sent: [
      sentNotification({ callId: "1", choice: "approve" }),
      sentNotification({ callId: "2", reply: "Go on" }),
      sentNotification({ callId: "3" }),
      sentNotification({ callId: "4", outcome: "waiting" }),
      sentNotification({ callId: "5", outcome: "stopped" }),
      sentNotification({
        callId: "6",
        outcome: "failed",
        failure: "token refused",
      }),
      sentNotification({ callId: "7", outcome: "sending" }),
      sentNotification({ callId: "8", outcome: "interrupted" }),
      sentNotification({ callId: "9", outcome: "stopped", isTest: true }),
      sentNotification({
        callId: "10",
        outcome: "failed",
        failure: "token refused",
        isTest: true,
      }),
    ],
  });
  open();

  const list = await screen.findByRole("list", { name: "Last sent" });
  const rows = within(list).getAllByRole("listitem");
  const texts = [
    /It brought “approve” at \d/u,
    /It brought your reply at \d/u,
    "Sent.",
    "Waiting for your answer.",
    "No longer needed there.",
    "Not sent: token refused. This Mac got it.",
    "Sending…",
    "Verdikt quit before you answered.",
    "Not answered.",
    /Not sent: token refused\.(?! This Mac)/u,
  ];
  expect(rows).toHaveLength(texts.length);
  for (const [at, text] of texts.entries()) {
    expect(rows[at]).toHaveTextContent(text);
  }
});

it("shows which secrets are set, and asks for the value of a missing one by its name", async () => {
  host.places.mockResolvedValue(
    notificationPlaces({
      tools: [
        notifierTool({
          found: offeredNotifier({ secrets: ["PHONE_TOKEN", "PHONE_USER"] }),
        }),
      ],
    }),
  );
  host.get.mockResolvedValue(
    toolDetail(toolSummary({ name: "phone/notify" }), {
      foundSecrets: [
        { name: "PHONE_TOKEN", found: "device", ready: true },
        { name: "PHONE_USER", found: "missing", ready: false },
      ],
    }),
  );
  const user = open();

  expect(
    await screen.findByRole("button", { name: "Change PHONE_TOKEN" }),
  ).toBeInTheDocument();
  await user.click(
    await screen.findByRole("button", { name: "Set PHONE_USER" }),
  );

  expect(
    within(await screen.findByRole("dialog")).getByDisplayValue("PHONE_USER"),
  ).toHaveAttribute("readonly");
});

it("offers the review rather than a test while its script is not trusted", async () => {
  host.places.mockResolvedValue(
    notificationPlaces({
      tools: [notifierTool({ found: offeredNotifier({ trust: "changed" }) })],
    }),
  );
  open();

  expect(
    await screen.findByRole("link", { name: "Review phone/notify" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Send a test" }),
  ).not.toBeInTheDocument();
});

it("stops sending and goes back to the places", async () => {
  const user = open();
  await user.click(
    await screen.findByRole("button", { name: "Stop sending to it" }),
  );

  expect(await screen.findByText("All the places")).toBeInTheDocument();
  expect(host.removeTool).toHaveBeenCalledWith({ name: "phone/notify" });
});

it("says when Verdikt no longer sends to the tool of an old link", async () => {
  host.places.mockResolvedValue(notificationPlaces());
  open();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Verdikt no longer sends notifications to this tool.",
  );
});
