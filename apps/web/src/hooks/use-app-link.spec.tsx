import { ORPCError } from "@orpc/client";
import { APP_LINK_MESSAGE, APP_LINK_REQUEST } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useLocation,
} from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  NORTHWIND_ID,
  SHOWING_NORTHWIND,
  serverWith,
} from "~/__tests__/server-state";
import { useAppLink } from "~/hooks/use-app-link";

const JOIN = {
  kind: "join",
  server: "https://verdikt.northwind.dev",
  token: "k7Qm2x9RtVbA4nLp",
} as const;

const MINE = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d";

const ALANS = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8e";

const PLAN = ".verdikt/tasks/speed-up/plan.md";

const DOC = { kind: "doc", server: JOIN.server, taskId: MINE, path: PLAN };

const host = vi.hoisted(() => ({
  openAccessLink: vi.fn<(input: unknown) => Promise<unknown>>(),
  getAccessLink: vi.fn<() => Promise<unknown>>(),
  getServer: vi.fn<() => Promise<unknown>>(),
  listTasks: vi.fn<() => Promise<unknown>>(),
  checkPaths: vi.fn<(input: unknown) => Promise<unknown>>(),
  memberTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  notify: vi.fn(),
  notifyWithAction:
    vi.fn<
      (code: string, options: { values: unknown; onAction: () => void }) => void
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { connectElectronHost } = await import("@repo/sdk/electron-client");
  const connection = connectElectronHost();
  const client = {
    preference: {
      get: () => Promise.resolve(SHOWING_NORTHWIND),
      set: () => Promise.resolve(null),
    },
    server: {
      openAccessLink: (input: unknown) => host.openAccessLink(input),
      getAccessLink: () => host.getAccessLink(),
      get: () => host.getServer(),
    },
    task: { list: () => host.listTasks() },
    document: { checkPaths: (input: unknown) => host.checkPaths(input) },
    team: { task: (input: unknown) => host.memberTask(input) },
  };
  return {
    onAppLink: (listener: Parameters<typeof connection.onAppLink>[0]) =>
      connection.onAppLink(listener),
    orpc: createTanstackQueryUtils(client as never),
  };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifyWithAction: host.notifyWithAction,
    notifyFailure: failureNoticeOn(host.notify),
  };
});

beforeEach(() => {
  host.openAccessLink.mockReset();
  host.openAccessLink.mockResolvedValue({
    kind: "reset",
    server: { host: "verdikt.northwind.dev" },
  });
  host.notify.mockReset();
  host.notifyWithAction.mockReset();
  host.getServer.mockResolvedValue(
    serverWith({
      organisation: { name: "Northwind" },
      server: { origin: JOIN.server, host: "verdikt.northwind.dev" },
      account: { email: "ada@northwind.dev", role: "member", name: null },
      link: "reachable",
      incompatibility: null,
    }),
  );
  host.listTasks.mockResolvedValue({
    tasks: [{ id: MINE, title: "Fix the login" }],
    flowConversations: [],
    toolConversations: [],
  });
  host.checkPaths.mockResolvedValue({
    paths: [{ path: PLAN, kind: "markdown" }],
  });
  host.memberTask.mockResolvedValue(null);
});

function Join() {
  const opened = useLocation({
    select: (location) => location.state.accessLink,
  });
  return (
    <p>
      Join, opened a {opened?.kind ?? "nothing"} for{" "}
      {opened?.server.host ?? "nobody"}
    </p>
  );
}

function openApp() {
  const posted: unknown[] = [];
  window.addEventListener("message", (event: MessageEvent) => {
    posted.push(event.data);
  });
  const root = createRootRoute({
    component: () => {
      useAppLink();
      return <Outlet />;
    },
  });
  const app = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <p>The app</p>,
  });
  const join = createRoute({
    getParentRoute: () => root,
    path: "/join",
    component: Join,
  });
  const task = createRoute({
    getParentRoute: () => root,
    path: "/tasks/$taskId",
    component: () => <p>My task</p>,
  });
  const memberTask = createRoute({
    getParentRoute: () => root,
    path: "/board/tasks/$taskId",
    component: () => <p>A member's task</p>,
  });
  const session = createRoute({
    getParentRoute: () => root,
    path: "/tasks/$taskId/sessions/$sessionId",
    component: () => <p>My session</p>,
  });
  const organization = createRoute({
    getParentRoute: () => root,
    path: "/settings/organizations",
    component: () => <p>Settings › Organizations</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([
      app,
      join,
      task,
      session,
      memberTask,
      organization,
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { posted, router };
}

function receive(link: unknown): void {
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        data: { type: APP_LINK_MESSAGE, link },
      }),
    );
  });
}

it("asks for the waiting link, hands a received one to the host, then opens /join without its token", async () => {
  const { posted } = openApp();
  await screen.findByText("The app");

  receive(JOIN);

  expect(
    await screen.findByText("Join, opened a reset for verdikt.northwind.dev"),
  ).toBeInTheDocument();
  expect(posted).toContainEqual({ type: APP_LINK_REQUEST });
  expect(host.openAccessLink).toHaveBeenCalledExactlyOnceWith(JOIN);
  expect(window.location.href).not.toContain(JOIN.token);
});

it.each([
  {
    refusal: "with the host's code",
    error: new ORPCError("GENERIC.ARGUMENT_INVALID"),
    code: "GENERIC.ARGUMENT_INVALID",
  },
  {
    refusal: "as unexpected without a code",
    error: new Error("host gone"),
    code: "UNEXPECTED",
  },
])(
  "says why the host did not take the link, $refusal",
  async ({ error, code }) => {
    host.openAccessLink.mockRejectedValue(error);
    openApp();
    await screen.findByText("The app");

    receive(JOIN);

    await vi.waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith(code);
    });
    expect(screen.getByText("The app")).toBeInTheDocument();
  },
);

describe("a document link", () => {
  it("opens a document of mine in my task, on its tab, without asking the host for an access link", async () => {
    const { router } = openApp();
    await screen.findByText("The app");

    receive(DOC);

    expect(await screen.findByText("My task")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/tasks/${MINE}`);
    expect(router.state.location.search).toMatchObject({
      tabs: [PLAN],
      doc: PLAN,
    });
    expect(host.openAccessLink).not.toHaveBeenCalled();
  });

  it("opens a member's document in their task", async () => {
    host.memberTask.mockResolvedValue({
      task: { taskId: ALANS, title: "Speed up the board" },
      member: { id: "alan", name: "Alan" },
      documents: [{ path: PLAN }],
      next: 1,
    });
    const { router } = openApp();
    await screen.findByText("The app");

    receive({ ...DOC, taskId: ALANS });

    expect(await screen.findByText("A member's task")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/board/tasks/${ALANS}`);
    expect(router.state.location.search).toMatchObject({ doc: PLAN });
  });

  it("answers a link of another server as a link to no document, naming no server", async () => {
    openApp();
    await screen.findByText("The app");

    receive({ ...DOC, server: "https://verdikt.acme-corp.io" });

    await vi.waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith("DOC_LINK.NOT_FOUND");
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(host.listTasks).not.toHaveBeenCalled();
    expect(host.memberTask).not.toHaveBeenCalled();
    expect(screen.getByText("The app")).toBeInTheDocument();
  });

  it("in solo says so with a toast, naming no server, whose action opens Settings › Organizations", async () => {
    host.getServer.mockResolvedValue(serverWith(null));
    const { router } = openApp();
    await screen.findByText("The app");

    receive(DOC);

    await vi.waitFor(() => {
      expect(host.notifyWithAction).toHaveBeenCalledExactlyOnceWith(
        "DOC_LINK.SOLO",
        { values: {}, onAction: expect.any(Function) },
      );
    });
    expect(host.notify).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(host.listTasks).not.toHaveBeenCalled();

    act(() => {
      host.notifyWithAction.mock.calls[0]?.[1].onAction();
    });

    expect(
      await screen.findByText("Settings › Organizations"),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/settings/organizations");
  });

  it("tells there is no document at the link", async () => {
    host.checkPaths.mockResolvedValue({ paths: [{ path: PLAN, kind: null }] });
    openApp();
    await screen.findByText("The app");

    receive(DOC);

    await vi.waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith("DOC_LINK.NOT_FOUND");
    });
    expect(screen.getByText("The app")).toBeInTheDocument();
  });
});

describe("a notification's link", () => {
  const SESSION = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c90";
  const THREAD = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c91";

  it("opens the session a notification was about", async () => {
    const { router } = openApp();
    await screen.findByText("The app");

    receive({
      kind: "notification",
      target: { kind: "session", taskId: MINE, sessionId: SESSION },
    });

    expect(await screen.findByText("My session")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(
      `/tasks/${MINE}/sessions/${SESSION}`,
    );
    expect(host.openAccessLink).not.toHaveBeenCalled();
  });

  it("opens the document of a commented thread, in a member's task too", async () => {
    const { router } = openApp();
    await screen.findByText("The app");

    receive({
      kind: "notification",
      target: {
        kind: "thread",
        taskId: ALANS,
        orgId: NORTHWIND_ID,
        memberTask: true,
        path: PLAN,
        threadId: THREAD,
      },
    });

    expect(await screen.findByText("A member's task")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/board/tasks/${ALANS}`);
    expect(router.state.location.search).toMatchObject({ doc: PLAN });
  });
});

describe("a place the command shows", () => {
  const PLACE = {
    kind: "place",
    taskId: MINE,
    path: null,
    orgId: null,
    memberTask: false,
  };

  it("opens the task", async () => {
    const { router } = openApp();
    await screen.findByText("The app");

    receive(PLACE);

    expect(await screen.findByText("My task")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/tasks/${MINE}`);
    expect(router.state.location.search).toEqual({});
  });

  it("opens a document of a member's task", async () => {
    const { router } = openApp();
    await screen.findByText("The app");

    receive({
      ...PLACE,
      taskId: ALANS,
      path: PLAN,
      orgId: NORTHWIND_ID,
      memberTask: true,
    });

    expect(await screen.findByText("A member's task")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/board/tasks/${ALANS}`);
    expect(router.state.location.search).toMatchObject({ doc: PLAN });
  });
});
