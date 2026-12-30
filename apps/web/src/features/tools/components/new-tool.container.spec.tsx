import { ORPCError } from "@orpc/client";
import type {
  AgentModels,
  OpenInList,
  Preferences,
  RepoList,
  ToolFileShown,
  ToolGroups,
} from "@repo/sdk";
import type { WriteToolInput } from "@repo/sdk/task";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  toolConversation,
  toolGroups,
  toolRepoId,
  toolSummary,
} from "~/__tests__/tools";
import { HeaderSlotProvider } from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewToolContainer } from "~/features/tools/new-tool.container";

const host = vi.hoisted(() => ({
  groups: vi.fn<() => Promise<ToolGroups>>(),
  guide: vi.fn<() => Promise<{ text: string }>>(),
  createFile:
    vi.fn<
      (input: { repoId: string | null; name: string }) => Promise<ToolFileShown>
    >(),
  writeTool: vi.fn<(input: WriteToolInput) => Promise<unknown>>(),
  repos: vi.fn<() => Promise<RepoList>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notifyFailure: failureNoticeOn(host.notify),
    notifySaveRefused: host.notify,
  };
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: {
      groups: () => host.groups(),
      guide: () => host.guide(),
      createFile: (input) => host.createFile(input),
    },
    task: { writeTool: (input) => host.writeTool(input) as never },
    repo: { list: () => host.repos() },
    preference: { get: () => Promise.resolve(PREFERENCES) },
    agentProvider: { models: () => Promise.resolve(MODELS) },
    openIn: { list: () => Promise.resolve(OPEN_IN) },
  });
});

const PLATFORM = {
  id: toolRepoId("platform"),
  name: "platform",
  firstName: "ada",
  root: "/code/platform",
  startBranch: null,
};

const OPEN_IN: OpenInList = {
  items: [{ id: "zed", kind: "editor", name: "Zed", hidden: false }],
  detected: true,
};

const PREFERENCES: Preferences = {
  theme: "system",
  lightTheme: "light",
  darkTheme: "dark",
  firstLaunch: "done",
  lastRepo: null,
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
  agent: null,
  defaultAgent: null,
  agentChoices: {},
  notificationSound: true,
  keepAwake: false,
  reportWriter: "agent",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  shortcuts: {},
  currentOrganisation: null,
};

const MODELS: AgentModels = {
  complete: false,
  hooksOff: false,
  models: [
    {
      value: "opus",
      displayName: "Opus",
      description: null,
      effortLevels: ["high"],
      supportsFastMode: false,
      isDefault: true,
      disabled: false,
      version: null,
      older: false,
      resolvedModel: null,
    },
  ],
};

function refusal(code: string) {
  return new ORPCError(code, { defined: true, status: 409, message: code });
}

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.groups.mockResolvedValue(
    toolGroups({ platform: [toolSummary({ name: "clients/add" })] }),
  );
  host.repos.mockResolvedValue({ repos: [PLATFORM] });
  host.guide.mockResolvedValue({ text: "A tool is a script." });
  host.writeTool.mockResolvedValue(toolConversation().task);
  host.createFile.mockResolvedValue({ name: "Zed", shown: "opened" });
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(search = "") {
  const root = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <Outlet />
        </HeaderSlotProvider>
      </TooltipProvider>
    ),
  });
  const app = createRoute({
    getParentRoute: () => root,
    id: "_app",
    component: Outlet,
  });
  const router = createRouter({
    routeTree: root.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/flows/tools/new/",
          component: NewToolContainer,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/flows/tools/edit/$",
          component: () => <p>The conversation</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/flows/tools/$",
          component: () => <p>Page of the tool</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/flows/tools/",
          component: () => <p>Tools list</p>,
        }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/flows/tools/new${search}`],
    }),
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), location: () => router.state.location };
}

function nameField(): Promise<HTMLElement> {
  return screen.findByRole("textbox", { name: "Name" });
}

function requestField(): HTMLElement {
  return screen.getByRole("textbox", { name: "What the tool should do" });
}

function askButton(): HTMLElement {
  return screen.getByRole("button", { name: /^Ask Claude/u });
}

it("asks Claude for the tool with its name, place and request, then opens the conversation beside it", async () => {
  const { user, location } = open();
  await user.type(await nameField(), "clients/count");
  expect(askButton()).toBeDisabled();
  await user.type(requestField(), "Count the clients.");
  await vi.waitFor(() => {
    expect(askButton()).toBeEnabled();
  });
  await user.keyboard("{Meta>}{Enter}{/Meta}");

  expect(await screen.findByText("The conversation")).toBeVisible();
  expect(host.writeTool).toHaveBeenCalledWith(
    expect.objectContaining({
      repoId: PLATFORM.id,
      name: "clients/count",
      purpose: "new",
      request: "Count the clients.",
      session: expect.objectContaining({ model: "opus", effort: "high" }),
    }),
  );
  expect(location().pathname).toBe("/flows/tools/edit/clients/count");
  expect(location().search).toEqual({
    repo: PLATFORM.id,
    conversation: host.writeTool.mock.calls[0]?.[0].id,
  });
});

it("writes a personal tool with no repository connected", async () => {
  host.repos.mockResolvedValue({ repos: [] });
  const { user } = open("?where=personal");
  await user.type(await nameField(), "clients/add");
  await user.type(requestField(), "Add a client.");
  expect(
    screen.getByText(/Claude writes the script in ~\/\.verdikt\/tools\//u),
  ).toBeVisible();
  await vi.waitFor(() => {
    expect(askButton()).toBeEnabled();
  });
  await user.click(askButton());

  await vi.waitFor(() => {
    expect(host.writeTool).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: null, name: "clients/add" }),
    );
  });
});

it("says as it is typed that a name is taken here, and asks nothing with it", async () => {
  const { user } = open();
  await user.type(await nameField(), "clients/add");
  await user.type(requestField(), "Add a client.");

  expect(await screen.findByRole("alert")).toHaveTextContent(
    /already has this name/u,
  );
  expect(await nameField()).toBeInvalid();
  expect(askButton()).toBeDisabled();
});

it("shows the text Claude is told, as the host gives it", async () => {
  const { user } = open();
  await nameField();
  await user.click(screen.getByRole("button", { name: "What Claude is told" }));

  expect(
    await screen.findByRole("region", { name: "What Claude is told" }),
  ).toHaveTextContent("A tool is a script.");
});

it("opens an empty file for who writes it alone", async () => {
  const { user, location } = open();
  const empty = await screen.findByRole("button", {
    name: "Open an empty file in Zed",
  });
  expect(empty).toBeDisabled();
  await user.type(await nameField(), "clients/count");
  await user.click(empty);

  expect(await screen.findByText("Page of the tool")).toBeVisible();
  expect(host.createFile).toHaveBeenCalledWith({
    repoId: PLATFORM.id,
    name: "clients/count",
  });
  expect(host.writeTool).not.toHaveBeenCalled();
  expect(location().pathname).toBe("/flows/tools/clients/count");
});

it("goes to the page of the tool once its file is there, even when the editor did not open", async () => {
  host.createFile.mockRejectedValue(refusal("TOOL.FILE_NOT_OPENED"));
  const { user, location } = open();
  await user.type(await nameField(), "clients/count");
  await user.click(
    screen.getByRole("button", { name: "Open an empty file in Zed" }),
  );

  expect(await screen.findByText("Page of the tool")).toBeVisible();
  expect(location().pathname).toBe("/flows/tools/clients/count");
  expect(host.notify).toHaveBeenCalledWith("TOOL.FILE_NOT_OPENED", {
    name: "Zed",
  });
});

it("stays on the form when the file could not be written", async () => {
  host.createFile.mockRejectedValue(refusal("TOOL.NOT_CREATED"));
  const { user } = open();
  const name = await nameField();
  await user.type(name, "clients/count");
  await user.click(
    screen.getByRole("button", { name: "Open an empty file in Zed" }),
  );

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("TOOL.NOT_CREATED", {
      name: "Zed",
    });
  });
  expect(name).toHaveValue("clients/count");
});

it("goes back to the tools on Escape, unless something is typed", async () => {
  const { user } = open();
  const name = await nameField();
  await user.type(name, "c");
  await user.keyboard("{Escape}");
  expect(name).toBeVisible();
  await user.clear(name);
  await user.keyboard("{Escape}");
  expect(await screen.findByText("Tools list")).toBeVisible();
});

it("opens ready for a tool that receives the notifications, and tells Claude so", async () => {
  const { user } = open("?where=personal&notifier=true");
  const name = await nameField();
  expect(name).toHaveValue("");
  expect(name).toHaveAttribute("placeholder", "phone/notify");
  expect(
    screen.getByRole("checkbox", { name: "Receiving Verdikt’s notifications" }),
  ).toBeChecked();
  expect(requestField()).toHaveValue(
    [
      "Send Verdikt’s notifications to …",
      "Wait for my answer there, and ignore everyone else.",
      "End each message with how to answer it, or say to open Verdikt.",
    ].join("\n"),
  );

  await user.type(name, "phone/notify");
  await vi.waitFor(() => {
    expect(askButton()).toBeEnabled();
  });
  await user.click(askButton());

  await vi.waitFor(() => {
    expect(host.writeTool).toHaveBeenCalledWith(
      expect.objectContaining({
        repoId: null,
        request: expect.stringContaining("Make it a notifier tool"),
      }),
    );
  });
});

it("keeps what was typed when the use of the tool changes", async () => {
  const { user } = open("?where=personal");
  await nameField();
  const use = screen.getByRole("checkbox", {
    name: "Receiving Verdikt’s notifications",
  });
  expect(use).not.toBeChecked();
  await user.click(use);
  expect(requestField()).toHaveDisplayValue(/^Send Verdikt’s notifications/u);
  await user.click(use);
  expect(requestField()).toHaveValue("");

  await user.type(requestField(), "Ring my phone.");
  await user.click(use);
  expect(requestField()).toHaveValue("Ring my phone.");
});

it("offers a tool of a repository no notifications", async () => {
  open();
  await nameField();

  expect(
    screen.queryByRole("checkbox", {
      name: "Receiving Verdikt’s notifications",
    }),
  ).not.toBeInTheDocument();
});
