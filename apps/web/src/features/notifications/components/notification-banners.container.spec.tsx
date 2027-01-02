import type { TaskList } from "@repo/sdk";
import type { Notification, NotificationTarget } from "@repo/sdk/notification";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { automation, occurrence } from "~/__tests__/automations";
import { resetStores } from "~/__tests__/resettable-stores";
import { toolConversation } from "~/__tests__/tools";
import { BANNER_DURATION_MS } from "~/features/notifications/components/notification-banner";
import { NotificationBannersContainer } from "~/features/notifications/notification-banners.container";
import { useRequestedThread } from "~/hooks/use-comment-view";
import { automationListQuery } from "~/lib/automation-queries";
import {
  preferencesQuery,
  serverQuery,
  taskListQuery,
} from "~/lib/host-queries";

const TASK = "0196a3c0-0000-7000-8000-000000000001";
const SESSION = "0196a3c0-0000-7000-8000-000000000002";
const OTHER_SESSION = "0196a3c0-0000-7000-8000-000000000003";
const THREAD = "0196a3c0-0000-7000-8000-000000000004";
const PATH = "docs/plan.md";
const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";
const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";

const host = vi.hoisted(() => ({
  listener: null as ((notification: Notification) => void) | null,
}));

const chime = vi.hoisted(() => ({ play: vi.fn<() => void>() }));

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/features/notifications/lib/chime", () => ({
  playChime: chime.play,
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    {},
    {
      onNotification: (listener) => {
        host.listener = listener;
        return () => {
          host.listener = null;
        };
      },
    },
  );
});

const SESSION_TARGET: NotificationTarget = {
  kind: "session",
  taskId: TASK,
  sessionId: SESSION,
};

const THREAD_TARGET: NotificationTarget = {
  kind: "thread",
  orgId: NORTHWIND,
  taskId: TASK,
  memberTask: false,
  path: PATH,
  threadId: THREAD,
};

const RUN = "0196a3c0-0000-7000-8000-00000000f10e";

const STEP_TARGET: NotificationTarget = {
  kind: "step",
  taskId: TASK,
  runId: RUN,
  seq: 2,
};

let next = 0;

function notification(overrides: Partial<Notification> = {}): Notification {
  next += 1;
  return {
    id: `notification-${next}`,
    kind: "reply-finished",
    title: `Reply ${next} finished`,
    subtitle: "Refactor the sync engine",
    body: "",
    target: SESSION_TARGET,
    sound: true,
    ...overrides,
  };
}

function arrive(sent: Notification): void {
  act(() => {
    host.listener?.(sent);
  });
}

function taskList(sessions: readonly string[]): TaskList {
  return {
    tasks: [
      {
        id: TASK,
        title: "Sync",
        pinned: false,
        pickedUp: null,
        sessions: sessions.map((id) => ({
          id,
          title: "Session",
          status: "idle",
          markedUnread: false,
          state: "open",
          lastActiveAt: "2026-12-01T10:00:00.000Z",
        })),
        repoName: "verdikt",
        branch: null,
        worktree: { status: "none" },
        state: "open",
      },
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  } as unknown as TaskList;
}

function RequestedThread() {
  return <output>{useRequestedThread(TASK, PATH) ?? "none"}</output>;
}

async function renderBanners(at = "/") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const root = createRootRoute({
    component: () => (
      <>
        <input aria-label="Prompt" />
        <RequestedThread />
        <NotificationBannersContainer />
        <Outlet />
      </>
    ),
  });
  const page = (path: string) =>
    createRoute({ getParentRoute: () => root, path, component: () => null });
  const router = createRouter({
    routeTree: root.addChildren([
      page("/"),
      page("/tasks/$taskId"),
      page("/tasks/$taskId/sessions/$sessionId"),
      page("/tasks/$taskId/runs/$runId/steps/$seq"),
      page("/board/tasks/$taskId"),
      page("/insights"),
      page("/automations/$automationId"),
      page("/automations/$automationId/runs/$occurrenceId"),
      page("/flows/$flowId/edit"),
      page("/settings/agents"),
      page("/settings/organization"),
      page("/settings/organization/not-sent"),
      page("/flows/tools/edit/$"),
    ]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("textbox", { name: "Prompt" });
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  return { router, queryClient };
}

function banner(name: string) {
  return screen.getByRole("group", { name });
}

function stack() {
  return screen.getByRole("region", { name: "Notifications" });
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  resetStores();
  chime.play.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

it("shows the title, the subtitle and the action of each kind", async () => {
  await renderBanners();

  arrive(
    notification({
      title: "Done",
      kind: "reply-finished",
      target: { ...SESSION_TARGET, sessionId: OTHER_SESSION },
    }),
  );
  arrive(notification({ title: "Needs you", kind: "needs-you" }));
  arrive(
    notification({ title: "Comment", kind: "comment", target: THREAD_TARGET }),
  );
  fireEvent.mouseEnter(stack());

  expect(banner("Done")).toHaveTextContent("Refactor the sync engine");
  expect(banner("Done")).toHaveTextContent("Open session");
  expect(banner("Needs you")).toHaveTextContent("Review");
  expect(banner("Comment")).toHaveTextContent("Open thread");
});

it("closes a banner after 5 seconds in a focused window", async () => {
  await renderBanners();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  arrive(notification({ title: "Done" }));
  advance(BANNER_DURATION_MS - 1);
  expect(banner("Done")).toBeInTheDocument();
  advance(1);

  expect(screen.queryByRole("group", { name: "Done" })).not.toBeInTheDocument();
});

it("holds the countdown while the window is in the background, then resumes where it stopped", async () => {
  await renderBanners();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  arrive(notification({ title: "Done" }));
  advance(2000);
  act(() => {
    window.dispatchEvent(new Event("blur"));
  });
  advance(60_000);
  expect(banner("Done")).toBeInTheDocument();

  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  advance(BANNER_DURATION_MS - 2000 - 1);
  expect(banner("Done")).toBeInTheDocument();
  advance(1);
  expect(screen.queryByRole("group", { name: "Done" })).not.toBeInTheDocument();
});

it("holds the countdown while the pointer rests on the banners", async () => {
  await renderBanners();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  arrive(notification({ title: "Done" }));
  advance(3000);
  fireEvent.mouseEnter(stack());
  advance(60_000);
  expect(banner("Done")).toBeInTheDocument();

  fireEvent.mouseLeave(stack());
  advance(BANNER_DURATION_MS - 3000);
  expect(screen.queryByRole("group", { name: "Done" })).not.toBeInTheDocument();
});

it("piles at most three banners, shows only the newest until hovered, then all of them", async () => {
  await renderBanners();

  for (const [index, title] of [
    "First",
    "Second",
    "Third",
    "Fourth",
  ].entries()) {
    arrive(
      notification({
        title,
        target: {
          ...SESSION_TARGET,
          sessionId: `0196a3c0-0000-7000-8000-00000000010${index}`,
        },
      }),
    );
  }

  expect(screen.getAllByRole("group")).toHaveLength(1);
  expect(banner("Fourth")).toBeInTheDocument();

  fireEvent.mouseEnter(stack());

  expect(
    screen
      .getAllByRole("group")
      .map((group) => group.getAttribute("aria-label")),
  ).toEqual(["Fourth", "Third", "Second"]);
});

function shownTitles(): readonly (string | null)[] {
  fireEvent.mouseEnter(stack());
  return screen
    .getAllByRole("group")
    .map((group) => group.getAttribute("aria-label"));
}

it("keeps one banner per session: a new one replaces the one it has, on top of the pile", async () => {
  await renderBanners();

  arrive(notification({ title: "Done" }));
  arrive(
    notification({
      title: "Other done",
      target: { ...SESSION_TARGET, sessionId: OTHER_SESSION },
    }),
  );
  arrive(notification({ title: "Needs you", kind: "needs-you" }));

  expect(shownTitles()).toEqual(["Needs you", "Other done"]);
});

it("lets a newer banner that needs the user replace the one its session shows", async () => {
  await renderBanners();

  arrive(notification({ title: "Permission", kind: "needs-you" }));
  arrive(notification({ title: "Question", kind: "needs-you" }));

  expect(shownTitles()).toEqual(["Question"]);
});

it("keeps the banner that needs the user: a finished reply of its session adds nothing and stays silent", async () => {
  await renderBanners();
  arrive(notification({ title: "Needs you", kind: "needs-you" }));
  chime.play.mockReset();

  arrive(notification({ title: "Done" }));

  expect(shownTitles()).toEqual(["Needs you"]);
  expect(chime.play).not.toHaveBeenCalled();
});

it("shows a finished reply again once the banner that needed the user is gone", async () => {
  await renderBanners();
  arrive(notification({ title: "Needs you", kind: "needs-you" }));
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

  arrive(notification({ title: "Done" }));

  expect(shownTitles()).toEqual(["Done"]);
});

it("still stacks one banner per comment, even on the same thread", async () => {
  await renderBanners();

  arrive(
    notification({ title: "First", kind: "comment", target: THREAD_TARGET }),
  );
  arrive(
    notification({ title: "Second", kind: "comment", target: THREAD_TARGET }),
  );

  expect(shownTitles()).toEqual(["Second", "First"]);
});

it("closes a banner with its round × button without opening the session", async () => {
  const { router } = await renderBanners();
  arrive(notification({ title: "Done" }));

  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

  expect(screen.queryByRole("group", { name: "Done" })).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/");
});

it("opens the session from the banner, and closes it", async () => {
  const { router } = await renderBanners();
  arrive(notification({ title: "Done" }));

  fireEvent.click(screen.getByRole("button", { name: "Open session" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK}/sessions/${SESSION}`,
    );
  });
  expect(screen.queryByRole("group", { name: "Done" })).not.toBeInTheDocument();
});

it("opens a thread's document in the task's panel and asks the reader for the thread", async () => {
  const { router } = await renderBanners();
  arrive(
    notification({ title: "Comment", kind: "comment", target: THREAD_TARGET }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Open thread" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/tasks/${TASK}`);
  });
  expect(router.state.location.search).toMatchObject({ doc: PATH });
  expect(screen.getByRole("status")).toHaveTextContent(THREAD);
});

it("opens a thread of a member's task on the board", async () => {
  const { router } = await renderBanners();
  arrive(
    notification({
      title: "Comment",
      kind: "comment",
      target: { ...THREAD_TARGET, memberTask: true },
    }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Open thread" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/board/tasks/${TASK}`);
  });
  expect(router.state.location.search).toMatchObject({ doc: PATH });
});

it("never takes the focus from where the user types", async () => {
  await renderBanners();
  const prompt = screen.getByRole("textbox", { name: "Prompt" });
  prompt.focus();

  arrive(notification({ title: "Done" }));

  expect(prompt).toHaveFocus();
  expect(
    fireEvent.mouseDown(screen.getByRole("button", { name: "Open session" })),
  ).toBe(false);
  expect(
    fireEvent.mouseDown(screen.getByRole("button", { name: "Dismiss" })),
  ).toBe(false);
});

it("closes on Escape only when the focus is inside it, and keeps the key from the page", async () => {
  await renderBanners();
  const pageEscape = vi.fn<(event: KeyboardEvent) => void>();
  window.addEventListener("keydown", pageEscape);
  arrive(notification({ title: "Done" }));

  fireEvent.keyDown(screen.getByRole("textbox", { name: "Prompt" }), {
    key: "Escape",
  });
  expect(banner("Done")).toBeInTheDocument();
  expect(pageEscape).toHaveBeenCalledOnce();

  fireEvent.keyDown(screen.getByRole("button", { name: "Open session" }), {
    key: "Escape",
  });

  expect(screen.queryByRole("group", { name: "Done" })).not.toBeInTheDocument();
  expect(pageEscape).toHaveBeenCalledOnce();
  window.removeEventListener("keydown", pageEscape);
});

it("shows nothing and stays silent for the session on screen", async () => {
  await renderBanners(`/tasks/${TASK}/sessions/${SESSION}`);

  arrive(notification({ title: "Done" }));

  expect(screen.queryByRole("group", { name: "Done" })).not.toBeInTheDocument();
  expect(chime.play).not.toHaveBeenCalled();
});

it("still shows a banner for another session of the same task", async () => {
  await renderBanners(`/tasks/${TASK}/sessions/${OTHER_SESSION}`);

  arrive(notification({ title: "Done" }));

  expect(banner("Done")).toBeInTheDocument();
});

it("shows nothing for a comment on the document open in the panel", async () => {
  await renderBanners(
    `/tasks/${TASK}/sessions/${SESSION}?doc=${encodeURIComponent(JSON.stringify(PATH))}`,
  );

  arrive(
    notification({ title: "Comment", kind: "comment", target: THREAD_TARGET }),
  );

  expect(
    screen.queryByRole("group", { name: "Comment" }),
  ).not.toBeInTheDocument();
});

it("closes when its session is opened another way", async () => {
  const { router } = await renderBanners();
  arrive(notification({ title: "Done" }));

  await act(() =>
    router.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: TASK, sessionId: SESSION },
    }),
  );

  expect(screen.queryByRole("group", { name: "Done" })).not.toBeInTheDocument();
});

it("closes when its session is archived or deleted", async () => {
  const { queryClient } = await renderBanners();
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, taskList([SESSION]));
  });
  arrive(notification({ title: "Done" }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(banner("Done")).toBeInTheDocument();

  act(() => {
    queryClient.setQueryData(
      taskListQuery().queryKey,
      taskList([OTHER_SESSION]),
    );
  });

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("group", { name: "Done" }),
    ).not.toBeInTheDocument();
  });
});

it("closes a comment's banner when its task is archived or deleted", async () => {
  const { queryClient } = await renderBanners();
  arrive(
    notification({ title: "Comment", kind: "comment", target: THREAD_TARGET }),
  );

  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("group", { name: "Comment" }),
    ).not.toBeInTheDocument();
  });
});

it("chimes for each notification main lets sound, and leaves the burst to main", async () => {
  await renderBanners();

  arrive(notification({ title: "First" }));
  arrive(notification({ title: "Second", sound: false }));
  arrive(notification({ title: "Third" }));

  expect(chime.play).toHaveBeenCalledTimes(2);
});

it("stays silent when the notification asks for no sound", async () => {
  await renderBanners();

  arrive(notification({ title: "Done", sound: false }));

  expect(banner("Done")).toBeInTheDocument();
  expect(chime.play).not.toHaveBeenCalled();
});

function shownIn(queryClient: QueryClient, currentOrganisation: string | null) {
  queryClient.setQueryData(serverQuery().queryKey, {
    connections: [{ orgId: NORTHWIND }],
    shown: currentOrganisation,
  } as never);
  queryClient.setQueryData(preferencesQuery().queryKey, {
    currentOrganisation,
  } as never);
}

function shownSpace(queryClient: QueryClient): unknown {
  return queryClient.getQueryData<{ currentOrganisation: unknown }>(
    preferencesQuery().queryKey,
  )?.currentOrganisation;
}

it("switches to the organisation of a member's thread before it opens it", async () => {
  const { router, queryClient } = await renderBanners();
  shownIn(queryClient, null);
  arrive(
    notification({
      title: "Comment",
      kind: "comment",
      target: { ...THREAD_TARGET, memberTask: true },
    }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Open thread" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/board/tasks/${TASK}`);
  });
  await vi.waitFor(() => {
    expect(shownSpace(queryClient)).toBe(NORTHWIND);
  });
});

it("opens in Personal a thread whose organisation is no longer connected", async () => {
  const { router, queryClient } = await renderBanners();
  shownIn(queryClient, NORTHWIND);
  arrive(
    notification({
      title: "Comment",
      kind: "comment",
      target: { ...THREAD_TARGET, orgId: CONTOSO },
    }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Open thread" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/tasks/${TASK}`);
  });
  await vi.waitFor(() => {
    expect(shownSpace(queryClient)).toBeNull();
  });
});

it("opens a session in the space of its task", async () => {
  const { router, queryClient } = await renderBanners();
  shownIn(queryClient, null);
  const list = taskList([SESSION]);
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: list.tasks.map((task) => ({ ...task, orgId: NORTHWIND })),
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  arrive(notification({ title: "Reply" }));

  fireEvent.click(screen.getByRole("button", { name: "Open session" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK}/sessions/${SESSION}`,
    );
  });
  await vi.waitFor(() => {
    expect(shownSpace(queryClient)).toBe(NORTHWIND);
  });
});

const STORAGE_TARGET: NotificationTarget = { kind: "storage", orgId: CONTOSO };

function connectedTo(
  queryClient: QueryClient,
  orgIds: readonly string[],
): void {
  queryClient.setQueryData(serverQuery().queryKey, {
    connections: orgIds.map((orgId) => ({ orgId })) as never,
    shown: NORTHWIND,
  });
}

it("opens the storage of the organisation a notification is about, from another one", async () => {
  const { router, queryClient } = await renderBanners();
  connectedTo(queryClient, [NORTHWIND, CONTOSO]);
  arrive(
    notification({ kind: "storage", title: "Full", target: STORAGE_TARGET }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Open Storage" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe("/insights");
  });
  expect(router.state.location.search).toEqual({ tab: "storage" });
  expect(queryClient.getQueryData(serverQuery().queryKey)?.shown).toBe(CONTOSO);
});

it("shows no storage banner over the Storage of its organisation", async () => {
  const { queryClient } = await renderBanners("/insights?tab=storage");
  connectedTo(queryClient, [NORTHWIND, CONTOSO]);

  arrive(
    notification({
      kind: "storage",
      title: "Northwind full",
      target: { kind: "storage", orgId: NORTHWIND },
    }),
  );
  arrive(
    notification({
      kind: "storage",
      title: "Contoso full",
      target: STORAGE_TARGET,
    }),
  );

  expect(banner("Contoso full")).toBeInTheDocument();
  expect(
    screen.queryByRole("group", { name: "Northwind full" }),
  ).not.toBeInTheDocument();
});

it("stays where it is for an organisation that was left", async () => {
  const { router, queryClient } = await renderBanners();
  connectedTo(queryClient, [NORTHWIND]);
  arrive(
    notification({ kind: "storage", title: "Full", target: STORAGE_TARGET }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Open Storage" }));

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("group", { name: "Full" }),
    ).not.toBeInTheDocument();
  });
  expect(router.state.location.pathname).toBe("/");
});

it("opens the suspended step a flow waits on, and closes it", async () => {
  const { router } = await renderBanners();
  arrive(
    notification({
      kind: "needs-you",
      title: "/ship",
      subtitle: "Has a question · Sync",
      target: STEP_TARGET,
    }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Review" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK}/runs/${RUN}/steps/2`,
    );
  });
  expect(
    screen.queryByRole("group", { name: "/ship" }),
  ).not.toBeInTheDocument();
});

it("shows nothing and stays silent for the suspended step on screen", async () => {
  await renderBanners(`/tasks/${TASK}/runs/${RUN}/steps/2`);

  arrive(
    notification({ kind: "needs-you", title: "/ship", target: STEP_TARGET }),
  );

  expect(
    screen.queryByRole("group", { name: "/ship" }),
  ).not.toBeInTheDocument();
  expect(chime.play).not.toHaveBeenCalled();
});

const SHIP = "project:/code/platform:ship";

function listWithConversation(): TaskList {
  const list = taskList([SESSION]);
  return {
    tasks: [],
    toolConversations: [],
    automationRuns: [],
    flowConversations: list.tasks.map((task) => ({
      task,
      sessionId: SESSION,
      flowId: SHIP,
      flowName: "ship",
      level: "project",
      path: ".verdikt/flows/ship.yaml",
      request: "add a judge step",
      purpose: "change",
      written: true,
      startedAt: "2026-12-01T10:00:00.000Z",
    })),
  };
}

it("opens the page of a flow conversation from its banner", async () => {
  const { router, queryClient } = await renderBanners();
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, listWithConversation());
  });
  arrive(notification({ title: "Done" }));

  fireEvent.click(screen.getByRole("button", { name: "Open session" }));

  await vi.waitFor(() => {
    expect(router.state.location.href).toBe(
      `/flows/${encodeURIComponent(SHIP)}/edit?conversation=${TASK}`,
    );
  });
});

it("shows nothing and stays silent for the flow conversation on screen", async () => {
  const { queryClient } = await renderBanners(
    `/flows/${encodeURIComponent(SHIP)}/edit?conversation=${TASK}`,
  );
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, listWithConversation());
  });

  arrive(notification({ title: "Done" }));

  expect(screen.queryByRole("group", { name: "Done" })).not.toBeInTheDocument();
  expect(chime.play).not.toHaveBeenCalled();
});

it("opens the page of a tool conversation from its banner, and stays silent there", async () => {
  const { router, queryClient } = await renderBanners();
  const [task] = taskList([SESSION]).tasks;
  if (task === undefined) throw new Error("the list holds no task");
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [],
      automationRuns: [],
      flowConversations: [],
      toolConversations: [toolConversation({ task, sessionId: SESSION })],
    });
  });
  arrive(notification({ title: "Done" }));

  fireEvent.click(screen.getByRole("button", { name: "Open session" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      "/flows/tools/edit/clients/add",
    );
  });
  expect(router.state.location.search).toMatchObject({ conversation: TASK });

  arrive(notification({ title: "Again" }));
  expect(
    screen.queryByRole("group", { name: "Again" }),
  ).not.toBeInTheDocument();
});

it.each([
  [
    "a paused automation",
    { kind: "automation", automationId: automation().id },
    `/automations/${automation().id}`,
  ],
  [
    "a held run",
    {
      kind: "held-run",
      automationId: automation().id,
      occurrenceId: occurrence().id,
    },
    `/automations/${automation().id}/runs/${occurrence().id}`,
  ],
] as const)(
  "opens the page of %s in the space it belongs to",
  async (_what, target, pathname) => {
    const { router, queryClient } = await renderBanners();
    connectedTo(queryClient, [NORTHWIND, CONTOSO]);
    for (const space of [null, NORTHWIND, CONTOSO]) {
      queryClient.setQueryData(automationListQuery(space).queryKey, {
        automations:
          space === CONTOSO
            ? [
                automation({
                  pause: { reason: "flow-missing", inputs: [], problem: null },
                  runs: [occurrence({ status: "held" })],
                }),
              ]
            : [],
      });
    }
    arrive(notification({ kind: "needs-you", title: "Client report", target }));

    fireEvent.click(screen.getByRole("button", { name: "Review" }));

    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe(pathname);
    });
    expect(queryClient.getQueryData(serverQuery().queryKey)?.shown).toBe(
      CONTOSO,
    );
  },
);

it("closes the banner of a pause once it has ended", async () => {
  const { queryClient } = await renderBanners();
  const listIs = (pause: ReturnType<typeof automation>["pause"]): void => {
    act(() => {
      queryClient.setQueryData(automationListQuery(null).queryKey, {
        automations: [automation({ pause })],
      });
    });
  };
  listIs({ reason: "flow-missing", inputs: [], problem: null });
  arrive(
    notification({
      kind: "needs-you",
      title: "Client report",
      target: { kind: "automation", automationId: automation().id },
    }),
  );
  expect(banner("Client report")).toBeInTheDocument();

  listIs(null);

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("group", { name: "Client report" }),
    ).not.toBeInTheDocument();
  });
});

it.each([
  ["a task", { kind: "task", taskId: TASK }, `/tasks/${TASK}`],
  ["the agents", { kind: "agents" }, "/settings/agents"],
  [
    "what an organisation was not sent",
    { kind: "unsent", orgId: CONTOSO },
    "/settings/organization/not-sent",
  ],
  [
    "an organisation",
    { kind: "organisation", orgId: CONTOSO },
    "/settings/organization",
  ],
] as const)(
  "opens the page of %s, and shows nothing once on it",
  async (_what, target, pathname) => {
    const { router, queryClient } = await renderBanners();
    connectedTo(queryClient, [NORTHWIND, CONTOSO]);
    arrive(notification({ kind: "needs-you", title: "First", target }));

    fireEvent.click(screen.getByRole("button", { name: "Review" }));

    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe(pathname);
    });
    arrive(notification({ kind: "needs-you", title: "Second", target }));
    expect(
      screen.queryByRole("group", { name: "Second" }),
    ).not.toBeInTheDocument();
  },
);

it("keeps the banner of missed runs, though nothing holds the automation", async () => {
  const { queryClient } = await renderBanners();
  const target = {
    kind: "automation",
    automationId: automation().id,
  } as const;
  act(() => {
    queryClient.setQueryData(automationListQuery(null).queryKey, {
      automations: [automation({ pause: null })],
    });
  });
  arrive(notification({ kind: "needs-you", title: "Paused", target }));
  arrive(notification({ kind: "step-failed", title: "Missed", target }));

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("group", { name: "Paused" }),
    ).not.toBeInTheDocument();
  });
  expect(banner("Missed")).toBeInTheDocument();
});
