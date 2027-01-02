import type { Session, Task, TaskList } from "@repo/sdk";
import type { QuitAnswer, QuitSubject } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { resetStores } from "~/__tests__/resettable-stores";
import { QuitConfirmContainer } from "~/features/session-status/quit-confirm.container";
import { useLiveScriptActions } from "~/hooks/use-live-scripts";
import { useSessionStatusActions } from "~/hooks/use-session-statuses";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  answers: [] as QuitAnswer[],
  requests: new Set<(subject: QuitSubject) => void>(),
  list: {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  } as TaskList,
}));

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    team: {
      pickUp: () => new Promise(() => undefined),
      documentPath: () => Promise.resolve({ path: null }),
    },
    task: {
      list: () => Promise.resolve(host.list),
      create: () => Promise.resolve(null),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
    answerQuit: (answer: QuitAnswer) => {
      host.answers.push(answer);
    },
    onQuitRequest: (listener: (subject: QuitSubject) => void) => {
      host.requests.add(listener);
      return () => {
        host.requests.delete(listener);
      };
    },
  };
});

const AT = "2026-11-16T10:00:00.000Z";
function session(index: number, status: Session["status"]): Session {
  return {
    id: `0190a4c0-0000-7000-9000-00000000000${String(index)}`,
    title: `Session ${String(index)}`,
    status,
    markedUnread: false,
    state: "on",
    lastActiveAt: AT,
    conversationMissing: false,
    agent: "claude",
  };
}

function task(index: number, sessions: Session[]): Task {
  return {
    id: `0190a4c0-0000-7000-8000-00000000000${String(index)}`,
    title: `Task ${String(index)}`,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions,
    repoName: "platform",
    branch: null,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: "/repos/platform",
      failure: null,
    },
    state: "on",
  };
}

function show(list: TaskList | null) {
  const queryClient = new QueryClient();
  if (list !== null) {
    host.list = list;
    queryClient.setQueryData(taskListQuery().queryKey, list);
  }
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <QuitConfirmContainer />
      </QueryClientProvider>,
    ),
  };
}

function requestQuit(subject: QuitSubject = "app"): void {
  act(() => {
    for (const listener of host.requests) {
      listener(subject);
    }
  });
}

beforeEach(() => {
  resetStores();
  host.answers.length = 0;
  host.requests.clear();
  host.list = {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };
});

it("answers quit at once when no session is working, and shows nothing", () => {
  show({
    tasks: [task(1, [session(1, "idle"), session(2, "needs-input")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  requestQuit();

  expect(host.answers).toEqual(["quit"]);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks when only a script runs, and names it with its task", async () => {
  show({
    tasks: [task(1, [session(1, "idle")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const actions = renderHook(() => useLiveScriptActions()).result.current;
  act(() => {
    actions.replace([
      { id: "run/0/0", taskId: task(1, []).id, script: "scripts/slow.sh" },
    ]);
  });

  requestQuit();

  const dialog = await screen.findByRole("dialog", { name: "Quit Verdikt" });
  expect(host.answers).toEqual(["asking"]);
  expect(dialog).toHaveTextContent("Quit while 1 script is running?");
  expect(dialog).toHaveTextContent("slow.shTask 1");
  expect(dialog).not.toHaveTextContent("scripts/slow.sh");
});

it("answers quit at once before the task list is known", () => {
  show(null);

  requestQuit();

  expect(host.answers).toEqual(["quit"]);
});

it("asks about the sessions working by their live status, not the listed one, marked unread or not", async () => {
  show({
    tasks: [
      task(1, [session(1, "idle"), session(2, "working")]),
      task(2, [session(3, "idle")]),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const actions = renderHook(() => useSessionStatusActions()).result.current;
  act(() => {
    actions.replace([
      {
        sessionId: session(1, "idle").id,
        status: "working",
        markedUnread: true,
        silent: false,
      },
      {
        sessionId: session(2, "idle").id,
        status: "idle",
        markedUnread: false,
        silent: false,
      },
      {
        sessionId: session(3, "idle").id,
        status: "working",
        markedUnread: false,
        silent: false,
      },
    ]);
  });

  requestQuit();

  const dialog = await screen.findByRole("dialog", { name: "Quit Verdikt" });
  expect(host.answers).toEqual(["asking"]);
  expect(dialog).toHaveTextContent("Quit while 2 agents are working?");
  expect(dialog).toHaveTextContent("Session 1Task 1");
  expect(dialog).toHaveTextContent("Session 3Task 2");
  expect(dialog).not.toHaveTextContent("Session 2");
});

it("reads the titles from the task list while it asks", async () => {
  const { queryClient } = show({
    tasks: [task(1, [session(1, "working")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  requestQuit();
  await screen.findByRole("dialog");

  const renamed = { ...session(1, "working"), title: "Renamed" };
  host.list = {
    tasks: [task(1, [renamed])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, host.list);
  });

  await waitFor(() => {
    expect(screen.getByRole("dialog")).toHaveTextContent("RenamedTask 1");
  });
});

it("answers keep when the user keeps working, and closes the dialog", async () => {
  show({
    tasks: [task(1, [session(1, "working")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  requestQuit();
  await screen.findByRole("dialog");

  fireEvent.click(screen.getByRole("button", { name: "Keep working" }));

  expect(host.answers).toEqual(["asking", "keep"]);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("answers quit on ⌘↵", async () => {
  show({
    tasks: [task(1, [session(1, "working")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  requestQuit();
  await screen.findByRole("dialog");

  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  expect(host.answers).toEqual(["asking", "quit"]);
});

it("asks about the window when it is the window that closes, and lets it close on Close window", async () => {
  show({
    tasks: [task(1, [session(1, "working")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  requestQuit("window");

  const dialog = await screen.findByRole("dialog", {
    name: "Close the window",
  });
  expect(dialog).toHaveTextContent(
    "Close the window while 1 agent is working?",
  );
  fireEvent.click(screen.getByRole("button", { name: /^Close window/ }));
  expect(host.answers).toEqual(["asking", "quit"]);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("lets the window close at once when no session is working", () => {
  show({
    tasks: [task(1, [session(1, "idle")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  requestQuit("window");

  expect(host.answers).toEqual(["quit"]);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks about the app when it quits while the window question is shown", async () => {
  show({
    tasks: [task(1, [session(1, "working")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  requestQuit("window");
  await screen.findByRole("dialog", { name: "Close the window" });

  requestQuit("app");

  await screen.findByRole("dialog", { name: "Quit Verdikt" });
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  await waitFor(() => {
    expect(host.answers).toEqual(["asking", "asking"]);
  });
});

it("gives the keyboard back to what had it once the user keeps working", async () => {
  const terminal = document.createElement("textarea");
  document.body.append(terminal);
  terminal.focus();
  show({
    tasks: [task(1, [session(1, "working")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  requestQuit("window");
  await screen.findByRole("dialog");
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Keep working" })).toHaveFocus();
  });

  fireEvent.click(screen.getByRole("button", { name: "Keep working" }));

  await waitFor(() => {
    expect(terminal).toHaveFocus();
  });
  terminal.remove();
});

it("stops listening once it leaves the page", () => {
  const view = show({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  view.unmount();

  expect(host.requests.size).toBe(0);
});

it("asks when a session that tells no status may be working", async () => {
  show({
    tasks: [task(1, [session(1, "idle"), session(2, "idle")])],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const { apply } = renderHook(() => useSessionStatusActions()).result.current;
  act(() => {
    apply([
      {
        sessionId: session(1, "idle").id,
        status: "idle",
        markedUnread: false,
        silent: true,
      },
    ]);
  });

  requestQuit();

  expect(
    await screen.findByText("Quit while 1 agent may be working?"),
  ).toBeVisible();
  expect(screen.getByText("Session 1")).toBeVisible();
  expect(screen.queryByText("Session 2")).not.toBeInTheDocument();
});
