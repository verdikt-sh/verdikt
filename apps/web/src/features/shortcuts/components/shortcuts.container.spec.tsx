import type { Task } from "@repo/sdk";
import type { ShortcutFired, ShortcutId } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ShortcutsContainer } from "~/features/shortcuts/shortcuts.container";
import { openInQuery, taskListQuery } from "~/lib/host-queries";
import { rememberLastSession } from "~/lib/task-panels";

const SHORTCUT_COUNT = 1;
const FIRST = "0190a4c0-0000-7000-8000-000000000001";
const SECOND = "0190a4c0-0000-7000-8000-000000000002";
const PINNED = "0190a4c0-0000-7000-8000-000000000003";
const SESSION = "0190a4c0-0000-7000-9000-00000000000a";

let router: ReturnType<typeof createRouter>;
let queryClient: QueryClient;
let taskViewLoaded: Promise<void> = Promise.resolve();

const host = vi.hoisted(() => ({
  openTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  taskList: vi.fn<() => Promise<unknown>>(),
  installation: { path: "/usr/local/bin/claude", version: "2.1.0" } as {
    path: string;
    version: string;
  } | null,
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
  listeners: new Set<(fired: ShortcutFired) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    openIn: {
      list: () =>
        Promise.resolve({
          items: [
            {
              id: "terminal",
              kind: "terminal",
              name: "Terminal",
              hidden: false,
            },
            { id: "finder", kind: "finder", name: "Finder", hidden: false },
          ],
          detected: true,
        }),
      openTask: (input: unknown) => host.openTask(input),
    },
    task: { list: () => host.taskList() },
    claudeCode: {
      find: () => Promise.resolve({ installation: host.installation }),
    },
  };
  return {
    hostPlatform: "darwin",
    chooseShortcut: (id: ShortcutId) => {
      for (const listener of host.listeners) listener({ id, index: 0 });
    },
    orpc: createTanstackQueryUtils(client as never),
    onShortcut: (listener: (fired: ShortcutFired) => void) => {
      host.listeners.add(listener);
      return () => host.listeners.delete(listener);
    },
  };
});

function task(id: string, pinned: boolean): Task {
  return {
    id,
    title: `Task ${id.slice(-1)}`,
    orgId: null,
    pinned,
    pickedUp: null,
    sessions:
      id === SECOND
        ? [
            {
              id: SESSION,
              title: "Write the tests",
              status: "idle",
              markedUnread: false,
              state: "on",
              lastActiveAt: "2026-11-16T10:00:00.000Z",
              conversationMissing: false,
            },
          ]
        : [],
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

const TASKS = {
  tasks: [task(FIRST, false), task(PINNED, true), task(SECOND, false)],
  flowConversations: [],
};

async function mount(path: string, { cached = true } = {}) {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  if (cached) {
    queryClient.setQueryData(taskListQuery().queryKey, TASKS);
  }
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <ShortcutsContainer />
        <Outlet />
      </>
    ),
  });
  const screens = (
    [
      ["/tasks/$taskId", "Task view"],
      ["/tasks/$taskId/sessions/$sessionId", "Session"],
      ["/new-task", "New task"],
      ["/settings", "Settings"],
      ["/settings/open-in", "Open in"],
    ] as const
  ).map(([routePath, text]) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: routePath,
      loader: ({ params }) =>
        Reflect.get(params, "taskId") === FIRST ? taskViewLoaded : undefined,
      component: () => <p>{text}</p>,
    }),
  );
  const memberTask = createRoute({
    getParentRoute: () => rootRoute,
    path: "/board/tasks/$taskId",
    staticData: { memberTask: true },
    component: () => <p>Member task</p>,
  });
  router = createRouter({
    routeTree: rootRoute.addChildren([...screens, memberTask]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await waitFor(() => {
    expect(host.listeners.size).toBe(SHORTCUT_COUNT);
  });
}

function fire(id: ShortcutId, index = 0): void {
  act(() => {
    for (const listener of host.listeners) {
      listener({ id, index });
    }
  });
}

function pathname(): string {
  return router.state.location.pathname;
}

async function onSecondPlace(): Promise<void> {
  await mount(`/tasks/${FIRST}`);
  fire("go-to-task", 2);
  await waitFor(() => {
    expect(pathname()).toBe(`/tasks/${SECOND}`);
  });
}

beforeEach(() => {
  taskViewLoaded = Promise.resolve();
  host.openTask.mockReset();
  host.openTask.mockResolvedValue({ shown: "~/Verdikt/fix-login" });
  host.taskList.mockReset();
  host.taskList.mockReturnValue(new Promise(() => undefined));
  host.installation = { path: "/usr/local/bin/claude", version: "2.1.0" };
  host.notify.mockReset();
  host.listeners.clear();
});

describe("ShortcutsContainer", () => {
  describe("⌘ O and ⇧ ⌘ O", () => {
    it("open the shown task in the first item of Open in, then in Finder", async () => {
      await mount(`/tasks/${FIRST}`);

      fire("open-in-editor");
      await waitFor(() => {
        expect(host.openTask).toHaveBeenCalledOnce();
      });
      fire("open-in-finder");

      await waitFor(() => {
        expect(host.openTask.mock.calls).toEqual([
          [{ taskId: FIRST, itemId: "terminal" }],
          [{ taskId: FIRST, itemId: "finder" }],
        ]);
      });
    });

    it("read the Open in list only when pressed, without watching it", async () => {
      await mount(`/tasks/${FIRST}`);

      fire("open-in-editor");
      await waitFor(() => {
        expect(host.openTask).toHaveBeenCalledOnce();
      });

      const list = queryClient
        .getQueryCache()
        .find({ queryKey: openInQuery().queryKey });
      expect(list?.getObserversCount() ?? 0).toBe(0);
    });

    it("open nothing on a member's task, which is not on this device", async () => {
      await mount(`/board/tasks/${FIRST}`);
      expect(await screen.findByText("Member task")).toBeInTheDocument();

      fire("open-in-editor");
      fire("open-in-finder");
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

      expect(host.openTask).not.toHaveBeenCalled();
    });

    it("open nothing outside a task", async () => {
      await mount("/new-task");

      fire("open-in-editor");
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

      expect(host.openTask).not.toHaveBeenCalled();
    });
  });

  describe("⌘ 1 to 9", () => {
    it("go to the task at that place in the sidebar, pinned ones first", async () => {
      await mount("/new-task");

      fire("go-to-task", 1);
      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${FIRST}`);
      });

      fire("go-to-task", 0);
      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${PINNED}`);
      });
      expect(await screen.findByText("Task view")).toBeInTheDocument();
    });

    it("read the task list first when it is not read yet", async () => {
      host.taskList.mockResolvedValue(TASKS);
      await mount("/settings/open-in", { cached: false });

      fire("go-to-task", 0);

      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${PINNED}`);
      });
    });

    it("do nothing past the last task, or for the task already shown", async () => {
      await mount(`/tasks/${SECOND}`);
      const entries = router.history.length;

      fire("go-to-task", 8);
      fire("go-to-task", 2);
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

      expect(pathname()).toBe(`/tasks/${SECOND}`);
      expect(router.history.length).toBe(entries);
    });

    it("go to the session the task was last on, and stay there when it is already shown", async () => {
      rememberLastSession(SECOND, SESSION);
      await mount("/new-task");

      fire("go-to-task", 2);
      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${SECOND}/sessions/${SESSION}`);
      });
      const entries = router.history.length;

      fire("go-to-task", 2);
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

      expect(router.history.length).toBe(entries);
      rememberLastSession(SECOND, null);
    });

    it("go back to the task just left while the next one is still loading", async () => {
      await mount(`/tasks/${PINNED}`);
      await screen.findByText("Task view");
      taskViewLoaded = new Promise(() => undefined);

      fire("go-to-task", 1);
      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${FIRST}`);
      });
      fire("go-to-task", 0);

      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${PINNED}`);
      });
    });

    it("work from Settings too", async () => {
      await mount("/settings/open-in");

      fire("go-to-task", 0);

      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${PINNED}`);
      });
    });
  });

  describe("⌘ [ and ⌘ ]", () => {
    it("go back and forward through the places visited", async () => {
      await mount(`/tasks/${FIRST}`);
      fire("go-to-task", 2);
      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${SECOND}`);
      });

      fire("back");
      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${FIRST}`);
      });

      fire("forward");
      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${SECOND}`);
      });
    });
  });

  describe("⌃ - and ⌃ ⇧ -", () => {
    const BACK = { key: "-", code: "Minus", ctrlKey: true };
    const FORWARD = { key: "_", code: "Minus", ctrlKey: true, shiftKey: true };

    it("go back and forward as ⌘ [ and ⌘ ] do", async () => {
      await onSecondPlace();

      expect(fireEvent.keyDown(document.body, BACK)).toBe(false);
      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${FIRST}`);
      });

      fireEvent.keyDown(document.body, FORWARD);
      await waitFor(() => {
        expect(pathname()).toBe(`/tasks/${SECOND}`);
      });
    });

    it("go back once while held", async () => {
      await onSecondPlace();
      const back = vi.spyOn(router.history, "back");

      fireEvent.keyDown(document.body, BACK);
      fireEvent.keyDown(document.body, { ...BACK, repeat: true });

      expect(back).toHaveBeenCalledOnce();
    });

    it("stay with the terminal that has the focus", async () => {
      await onSecondPlace();
      const back = vi.spyOn(router.history, "back");
      const terminal = document.createElement("div");
      terminal.dataset.terminalView = "";
      const input = document.createElement("textarea");
      terminal.append(input);
      document.body.append(terminal);
      input.focus();

      expect(fireEvent.keyDown(input, BACK)).toBe(true);
      expect(fireEvent.keyDown(input, FORWARD)).toBe(true);

      expect(back).not.toHaveBeenCalled();
      expect(pathname()).toBe(`/tasks/${SECOND}`);
      terminal.remove();
    });
  });

  describe("⌘ N and ⌘ ,", () => {
    it("open New task and Settings", async () => {
      await mount(`/tasks/${FIRST}`);

      fire("new-task");
      await waitFor(() => {
        expect(pathname()).toBe("/new-task");
      });

      fire("settings");
      await waitFor(() => {
        expect(pathname()).toBe("/settings");
      });
    });

    it("leave New task closed while Claude Code is missing, and stay in a section of Settings", async () => {
      host.installation = null;
      await mount("/settings/open-in");
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

      fire("new-task");
      fire("settings");
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

      expect(pathname()).toBe("/settings/open-in");
    });
  });
});
