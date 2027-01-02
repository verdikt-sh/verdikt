import type { Session, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { FlowConversationContainer } from "~/features/terminal/flow-conversation.container";
import { noteUserAt, userLeftTerminalOf } from "~/lib/terminal-focus";

const TALK = "0190a4c0-0000-7000-8000-000000000003";
const SESSION = "0190a4c0-0000-7000-9000-000000000003";
const SHIP = "project:/code/platform:ship";

const host = vi.hoisted(() => ({
  tasks: vi.fn<() => Promise<TaskList>>(),
  turn: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    task: { list: () => host.tasks() },
    session: { turn: (input) => host.turn(input) },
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

vi.mock("~/features/terminal/session-terminal.container", () => ({
  SessionTerminalContainer: ({ sessionId }: { sessionId: string }) => (
    <output aria-label="Terminal">{sessionId}</output>
  ),
}));

function listWith(session: Partial<Session>): TaskList {
  return {
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: [
      {
        task: {
          id: TALK,
          title: "Change /ship: add a judge step",
          orgId: null,
          pinned: false,
          pickedUp: null,
          sessions: [
            {
              id: SESSION,
              title: "Change /ship",
              status: "idle",
              markedUnread: false,
              state: "on",
              lastActiveAt: "2026-12-01T10:00:00.000Z",
              conversationMissing: false,
              agent: "claude",
              ...session,
            },
          ],
          repoName: "platform",
          branch: "main",
          worktree: {
            kind: "checkout",
            status: "ready",
            path: "/code/platform",
            failure: null,
          },
          state: "on",
        },
        sessionId: SESSION,
        flowId: SHIP,
        flowName: "ship",
        level: "project",
        path: ".verdikt/flows/ship.yaml",
        request: "add a judge step",
        purpose: "change",
        written: true,
        startedAt: "2026-12-01T10:00:00.000Z",
      },
    ],
  };
}

function renderConversation(conversation = TALK): void {
  const root = createRootRoute({
    validateSearch: (search): { conversation?: string } =>
      typeof search.conversation === "string"
        ? { conversation: search.conversation }
        : {},
    component: FlowConversationContainer,
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/flows/$flowId/edit",
      }),
    ]),
    history: createMemoryHistory({
      initialEntries: [
        `/flows/${encodeURIComponent(SHIP)}/edit?conversation=${conversation}`,
      ],
    }),
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  host.tasks.mockReset();
  host.turn.mockReset();
  host.turn.mockResolvedValue(null);
});

it("shows the terminal of the conversation", async () => {
  host.tasks.mockResolvedValue(listWith({}));
  renderConversation();

  expect(await screen.findByLabelText("Terminal")).toHaveTextContent(SESSION);
});

it("knows the user went elsewhere while its terminal was on its way", async () => {
  host.tasks.mockResolvedValue(listWith({}));
  renderConversation();
  await screen.findByLabelText("Terminal");

  noteUserAt("elsewhere");

  expect(userLeftTerminalOf(SESSION)).toBe(true);
});

it("says a conversation nobody knows is no longer on this computer", async () => {
  host.tasks.mockResolvedValue(listWith({}));
  renderConversation("0190a4c0-0000-7000-8000-0000000000ff");

  expect(
    await screen.findByText("This conversation is no longer on this computer."),
  ).toBeVisible();
});

it("says so too when Claude lost its file", async () => {
  host.tasks.mockResolvedValue(
    listWith({ state: "off", conversationMissing: true }),
  );
  renderConversation();

  expect(
    await screen.findByText("This conversation is no longer on this computer."),
  ).toBeVisible();
  expect(screen.queryByLabelText("Terminal")).not.toBeInTheDocument();
});

it("resumes a conversation that is off", async () => {
  host.tasks.mockResolvedValue(listWith({ state: "off" }));
  renderConversation();

  await userEvent.click(await screen.findByRole("button", { name: "Resume" }));

  await waitFor(() => {
    expect(host.turn).toHaveBeenCalledWith({
      sessionId: SESSION,
      state: "on",
    });
  });
});
