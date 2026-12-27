import type { ArchivedTaskRead, ConversationRead } from "@repo/sdk/archive";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  ARCHIVED_TASK,
  ARCHIVED_TASK_ID,
  openArchivedPage,
  WRITE_SESSION_ID,
} from "~/__tests__/archived-pages";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { ArchivedFlowConversationContainer } from "~/features/archived/archived-flow-conversation.container";
import { ArchivedSessionContainer } from "~/features/archived/archived-session.container";
import { ArchivedTaskSessionContainer } from "~/features/archived/archived-task-session.container";

const host = vi.hoisted(() => ({
  conversation: vi.fn<(input: unknown) => Promise<ConversationRead>>(),
  task: vi.fn<(input: unknown) => Promise<ArchivedTaskRead>>(),
  restoreSession: vi.fn<(input: unknown) => Promise<never>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    archive: {
      task: (input) => host.task(input),
      conversation: (input) => host.conversation(input),
    },
    task: {
      archived: () =>
        Promise.resolve({
          tasks: [],
          flowConversations: [],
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
        }),
    },
    flow: { taskRuns: () => Promise.resolve({ runs: [] }) },
    session: { restore: (input) => host.restoreSession(input) },
    claudeCode: {
      find: () =>
        Promise.resolve({
          installation: { path: "/usr/local/bin/claude", version: "2.1.0" },
        }),
    },
  });
});

const TASK_SESSION = {
  at: "/archived/tasks/$archivedTaskId/sessions/$archivedSessionId",
  path: `/archived/tasks/${ARCHIVED_TASK_ID}/sessions/${WRITE_SESSION_ID}`,
  screen: <ArchivedTaskSessionContainer />,
};

beforeEach(() => {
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
