import type { ArchivedList } from "@repo/sdk";
import type {
  ArchivedTaskRead,
  ConversationDownload,
  ConversationRead,
  ServerConversations,
  ServerConversationState,
} from "@repo/sdk/archive";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ARCHIVED_TASK,
  ARCHIVED_TASK_ID,
  openArchivedPage,
  WRITE_SESSION_ID,
} from "~/__tests__/archived-pages";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { ArchivedFlowConversationContainer } from "~/features/archived/archived-flow-conversation.container";
import { ArchivedSessionContainer } from "~/features/archived/archived-session.container";
import { ArchivedTaskSessionContainer } from "~/features/archived/archived-task-session.container";
import { ArchivedToolConversationContainer } from "~/features/archived/archived-tool-conversation.container";

const host = vi.hoisted(() => ({
  conversation: vi.fn<(input: unknown) => Promise<ConversationRead>>(),
  serverConversations:
    vi.fn<(input: unknown) => Promise<ServerConversations>>(),
  downloadConversation:
    vi.fn<(input: unknown) => Promise<ConversationDownload["ended"]>>(),
  task: vi.fn<(input: unknown) => Promise<ArchivedTaskRead>>(),
  restoreSession: vi.fn<(input: unknown) => Promise<never>>(),
  archived: vi.fn<(input: { orgId: string | null }) => Promise<ArchivedList>>(),
}));

const ARCHIVED_SESSIONS: ArchivedList = {
  tasks: [],
  flowConversations: [],
  toolConversations: [],
  sessions: [
    {
      id: WRITE_SESSION_ID,
      title: "Try a shorter intro",
      taskId: ARCHIVED_TASK_ID,
      taskTitle: "Speed up the video import",
      repoName: "website",
      archivedAt: "2026-11-12T12:00:00.000Z",
    },
  ],
};

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const { serverShowingTheTask } = await import("~/__tests__/archived-pages");
  return fakeHost({
    server: { get: () => serverShowingTheTask(host.task(undefined)) },
    automation: { runsOfTasks: () => Promise.resolve({ runs: [] }) },
    archive: {
      serverConversations: (input) => host.serverConversations(input),
      downloadConversation: async (input) => ({
        ended: await host.downloadConversation(input),
      }),
      task: (input) => host.task(input),
      conversation: (input) => host.conversation(input),
    },
    task: { archived: (input) => host.archived(input) },
    flow: { taskRuns: () => Promise.resolve({ runs: [] }) },
    session: { restore: (input) => host.restoreSession(input) },
    agentProvider: {
      find: () =>
        Promise.resolve({
          installation: {
            agent: "Claude",
            path: "/usr/local/bin/claude",
            version: "2.1.0",
          },
        }),
    },
  });
});

const TASK_SESSION = {
  at: "/archived/tasks/$archivedTaskId/sessions/$archivedSessionId",
  path: `/archived/tasks/${ARCHIVED_TASK_ID}/sessions/${WRITE_SESSION_ID}`,
  screen: <ArchivedTaskSessionContainer />,
};

const DOWNLOADED: ConversationRead = {
  messages: [{ from: "assistant", text: "Done, from the server." }],
  whole: true,
};

function serverSays(state: ServerConversationState): void {
  host.serverConversations.mockResolvedValue({
    orgId: NORTHWIND_ID,
    conversations: [{ sessionId: WRITE_SESSION_ID, state }],
  });
}

beforeEach(() => {
  host.archived.mockReset().mockResolvedValue(ARCHIVED_SESSIONS);
  host.serverConversations
    .mockReset()
    .mockResolvedValue({ orgId: null, conversations: [] });
  host.downloadConversation.mockReset().mockResolvedValue("not-shared");
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollTo = () => undefined;
  for (const size of [
    "clientHeight",
    "clientWidth",
    "offsetHeight",
    "offsetWidth",
  ] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(900);
  }
  host.restoreSession.mockReset().mockReturnValue(new Promise(() => undefined));
  host.task.mockReset().mockResolvedValue({
    ...ARCHIVED_TASK,
    flowConversation: {
      sessionId: WRITE_SESSION_ID,
      flowId: "flow-1",
      flowName: "release",
      request: "Tag the release",
    },
  });
  host.conversation.mockReset().mockResolvedValue({
    messages: [
      { from: "user", text: "Rename the button" },
      { from: "assistant", text: "Done, it says Export now." },
    ],
    whole: true,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows what was said in the session, read-only, under its task", async () => {
  openArchivedPage(TASK_SESSION);

  const said = await screen.findByRole("log", { name: "Conversation" });
  expect(said).toHaveTextContent("You: Rename the button");
  expect(said).toHaveTextContent("Agent: Done, it says Export now.");
  expect(
    screen.getByText("Read-only. Restore it to continue the conversation."),
  ).toBeVisible();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(
    within(breadcrumb).getByRole("link", { name: "Rename the export button" }),
  ).toHaveAttribute("href", `/archived/tasks/${ARCHIVED_TASK_ID}`);
  expect(breadcrumb).toHaveTextContent("Write the label");
});

it("says when only the end of the conversation is shown", async () => {
  host.conversation.mockResolvedValue({
    messages: [{ from: "assistant", text: "Done." }],
    whole: false,
  });

  openArchivedPage(TASK_SESSION);

  expect(
    await screen.findByText("Only the end of this conversation is shown."),
  ).toBeVisible();
});

it("says when this computer has no copy of the conversation", async () => {
  host.conversation.mockResolvedValue(null);

  openArchivedPage(TASK_SESSION);

  expect(
    await screen.findByText(
      "Verdikt has no copy of this conversation on this Mac.",
    ),
  ).toBeVisible();
});

it("opens an archived session of a task that is still there", async () => {
  openArchivedPage({
    at: "/archived/sessions/$archivedSessionId",
    path: `/archived/sessions/${WRITE_SESSION_ID}`,
    screen: <ArchivedSessionContainer />,
  });

  expect(
    await screen.findByRole("log", { name: "Conversation" }),
  ).toHaveTextContent("Rename the button");
  expect(
    screen.getByRole("navigation", { name: "Breadcrumb" }),
  ).toHaveTextContent("Archived/Try a shorter intro");
});

it("says which space holds an archived session of another space than the one shown", async () => {
  host.task.mockResolvedValue({ ...ARCHIVED_TASK, orgId: NORTHWIND_ID });
  host.archived.mockImplementation(({ orgId }) =>
    Promise.resolve(
      orgId === null
        ? ARCHIVED_SESSIONS
        : { ...ARCHIVED_SESSIONS, sessions: [] },
    ),
  );

  openArchivedPage({
    at: "/archived/sessions/$archivedSessionId",
    path: `/archived/sessions/${WRITE_SESSION_ID}`,
    screen: <ArchivedSessionContainer />,
  });

  expect(
    await screen.findByText("This archived session is in Personal"),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Switch to Personal" }),
  ).toBeVisible();
  expect(screen.queryByText("Try a shorter intro")).not.toBeInTheDocument();
});

it("opens an archived flow conversation", async () => {
  openArchivedPage({
    at: "/archived/flow-conversations/$archivedTaskId",
    path: `/archived/flow-conversations/${ARCHIVED_TASK_ID}`,
    screen: <ArchivedFlowConversationContainer />,
  });

  expect(
    await screen.findByRole("log", { name: "Conversation" }),
  ).toHaveTextContent("Rename the button");
  expect(
    screen.getByRole("navigation", { name: "Breadcrumb" }),
  ).toHaveTextContent("Archived//release");
});

describe("an archived tool conversation", () => {
  const PAGE = {
    at: "/archived/tool-conversations/$archivedTaskId",
    path: `/archived/tool-conversations/${ARCHIVED_TASK_ID}`,
    screen: <ArchivedToolConversationContainer />,
  };

  it("opens", async () => {
    host.task.mockResolvedValue({
      ...ARCHIVED_TASK,
      toolConversation: {
        sessionId: WRITE_SESSION_ID,
        repoId: null,
        toolName: "clients/add",
        request: "Add a client",
      },
    });
    openArchivedPage(PAGE);

    expect(
      await screen.findByRole("log", { name: "Conversation" }),
    ).toHaveTextContent("Rename the button");
    expect(
      screen.getByRole("navigation", { name: "Breadcrumb" }),
    ).toHaveTextContent("Archived/clients/add");
  });

  it("goes to the tools when it was restored since", async () => {
    host.task.mockResolvedValue(null);
    const router = openArchivedPage(PAGE);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/flows/tools");
    });
  });
});

it("keeps the session on the page while it is being restored", async () => {
  openArchivedPage({
    at: "/archived/sessions/$archivedSessionId",
    path: `/archived/sessions/${WRITE_SESSION_ID}`,
    screen: <ArchivedSessionContainer />,
  });
  const restore = await screen.findByRole("button", { name: "Restore" });
  await waitFor(() => {
    expect(restore).not.toHaveAttribute("aria-disabled");
  });

  fireEvent.click(restore);

  await waitFor(() => {
    expect(host.restoreSession).toHaveBeenCalled();
  });
  expect(screen.getByRole("main", { name: "Archived session" })).toBeVisible();
});

it("goes to the flows when the flow conversation was restored since", async () => {
  host.task.mockResolvedValue(null);

  const router = openArchivedPage({
    at: "/archived/flow-conversations/$archivedTaskId",
    path: `/archived/flow-conversations/${ARCHIVED_TASK_ID}`,
    screen: <ArchivedFlowConversationContainer />,
  });

  await waitFor(() => {
    expect(router.state.location.pathname).toBe("/flows");
  });
});

it("asks the server for nothing when the conversation is on this computer", async () => {
  openArchivedPage(TASK_SESSION);

  await screen.findByRole("log", { name: "Conversation" });

  expect(host.serverConversations).not.toHaveBeenCalled();
  expect(host.downloadConversation).not.toHaveBeenCalled();
});

it("downloads a conversation only the server has, says from where, then shows it as one that cannot be continued", async () => {
  host.conversation.mockResolvedValue(null);
  serverSays("available");
  const { promise, resolve } =
    Promise.withResolvers<ConversationDownload["ended"]>();
  host.downloadConversation.mockReturnValue(promise);

  openArchivedPage(TASK_SESSION);

  expect(await screen.findByText("Downloading from Northwind")).toBeVisible();
  expect(host.downloadConversation).toHaveBeenCalledExactlyOnceWith({
    taskId: ARCHIVED_TASK_ID,
    sessionId: WRITE_SESSION_ID,
  });

  host.conversation.mockResolvedValue(DOWNLOADED);
  resolve("downloaded");

  expect(
    await screen.findByRole("log", { name: "Conversation" }),
  ).toHaveTextContent("Done, from the server.");
  expect(
    screen.getByText("Read-only. Restore it to continue the conversation."),
  ).toBeVisible();
  expect(host.downloadConversation).toHaveBeenCalledTimes(1);
});

it("keeps what arrives after the page was left, and shows it at once on the way back", async () => {
  host.conversation.mockResolvedValue(null);
  serverSays("available");
  const { promise, resolve } =
    Promise.withResolvers<ConversationDownload["ended"]>();
  host.downloadConversation.mockReturnValue(promise);
  const router = openArchivedPage(TASK_SESSION);
  await screen.findByText("Downloading from Northwind");

  await act(() => router.navigate({ to: "/archived" }));
  await screen.findByText("Archived list");
  host.conversation.mockResolvedValue(DOWNLOADED);
  resolve("downloaded");
  await waitFor(() => {
    expect(host.conversation).toHaveBeenCalledTimes(2);
  });
  act(() => {
    router.history.back();
  });

  expect(
    await screen.findByRole("log", { name: "Conversation" }),
  ).toHaveTextContent("Done, from the server.");
  expect(host.downloadConversation).toHaveBeenCalledTimes(1);
});

it.each([
  {
    ended: "server-away" as const,
    text: "Connect to Northwind to open it",
  },
  {
    ended: "corrupted" as const,
    text: "This conversation did not arrive whole from Northwind.",
  },
  {
    ended: "interrupted" as const,
    text: "This conversation could not be downloaded.",
  },
])("says a download ended $ended, and tries again", async ({ ended, text }) => {
  host.conversation.mockResolvedValue(null);
  serverSays("available");
  host.downloadConversation.mockResolvedValue(ended);
  openArchivedPage(TASK_SESSION);
  expect(await screen.findByText(text)).toBeVisible();

  host.conversation.mockResolvedValue(DOWNLOADED);
  host.downloadConversation.mockResolvedValue("downloaded");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  expect(
    await screen.findByRole("log", { name: "Conversation" }),
  ).toBeVisible();
});

it.each([
  {
    state: "signed-out" as const,
    text: "Sign in to Northwind again to open it",
  },
  { state: "app-outdated" as const, text: "Update Verdikt to open it" },
  {
    state: "server-outdated" as const,
    text: "The server of Northwind must be updated before you can open it",
  },
  {
    state: "pruned" as const,
    text: "Northwind no longer has this conversation.",
  },
  {
    state: "not-kept" as const,
    text: "Neither this Mac nor Northwind has a copy of this conversation.",
  },
  {
    state: "too-large" as const,
    text: "This conversation is too large to download.",
  },
])("says why a conversation cannot be had: $state", async ({ state, text }) => {
  host.conversation.mockResolvedValue(null);
  serverSays(state);

  openArchivedPage(TASK_SESSION);

  expect(await screen.findByText(text)).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Retry" }),
  ).not.toBeInTheDocument();
  expect(host.downloadConversation).not.toHaveBeenCalled();
});

it("asks a server out of reach again, then downloads", async () => {
  host.conversation.mockResolvedValue(null);
  serverSays("server-away");
  openArchivedPage(TASK_SESSION);
  expect(
    await screen.findByText("Connect to Northwind to open it"),
  ).toBeVisible();

  serverSays("available");
  host.downloadConversation.mockReturnValue(new Promise(() => undefined));
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  expect(await screen.findByText("Downloading from Northwind")).toBeVisible();
});
