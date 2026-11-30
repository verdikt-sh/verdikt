import { ORPCError } from "@orpc/client";
import type { CommentThread, Session, Task, TaskList } from "@repo/sdk";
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
  renderHook,
  screen,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { PasteToAgentContainer } from "~/features/comments/paste-to-agent.container";
import {
  type PasteRequest,
  usePasteRequestActions,
} from "~/hooks/use-paste-request";
import { taskListQuery } from "~/lib/host-queries";
import {
  panelSearchMiddlewares,
  validatePanelSearch,
} from "~/lib/panel-search";

const host = vi.hoisted(() => ({
  paste: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: {
      list: () => new Promise(() => undefined),
      create: () => new Promise(() => undefined),
    },
    session: { paste: (input: unknown) => host.paste(input) },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const OTHER_TASK_ID = "0190a4c0-0000-7000-8000-000000000002";
const FIRST_ID = "0190a4c0-0000-7000-9000-000000000001";
const SECOND_ID = "0190a4c0-0000-7000-9000-000000000002";
const AT = "2026-11-16T10:00:00.000Z";

const THREAD: CommentThread = {
  id: "0190a4c0-0000-7000-c000-000000000001",
  taskId: TASK_ID,
  path: "docs/plan.md",
  anchor: {
    unit: "block",
    exact: "Redis keeps the sessions.",
    prefix: null,
    suffix: null,
  },
  createdAt: AT,
  resolvedAt: null,
  comments: [
    {
      id: "0190a4c0-0000-7000-b000-000000000001",
      author: { id: "0190a4c0-0000-7000-a000-000000000001", name: "Léa" },
      body: "Why not Postgres?",
      createdAt: AT,
      editedAt: null,
      deleted: false,
    },
  ],
};

const START = `/tasks/${TASK_ID}/sessions/${FIRST_ID}?doc=docs%2Fplan.md`;

let actions: ReturnType<typeof usePasteRequestActions> | null = null;

const TEXT =
  "A comment on docs/plan.md:\n\n> Redis keeps the sessions.\nWhy not Postgres?\n";

function request(
  taskId = TASK_ID,
  owner: PasteRequest["owner"] = "me",
): PasteRequest {
  return {
    taskId,
    owner,
    path: "docs/plan.md",
    threads: [THREAD],
    outdated: new Set(),
    all: false,
  };
}

function session(
  [id, title]: [string, string],
  status: Session["status"] = "idle",
): Session {
  return {
    id,
    title,
    status,
    markedUnread: false,
    state: "on",
    lastActiveAt: AT,
    conversationMissing: false,
  };
}

function task(sessions: Session[]): Task {
  return {
    id: TASK_ID,
    title: "Fix the login",
    pinned: false,
    pickedUp: null,
    sessions,
    repoName: "platform",
    branch: null,
    worktree: { status: "ready", path: "/repos/platform", failure: null },
    state: "on",
  };
}

beforeAll(async () => {
  await import("~/features/comments/components/paste/paste-dialog");
});

beforeEach(() => {
  host.paste.mockReset();
  actions = null;
});

afterEach(() => {
  act(() => {
    actions?.close();
  });
});

function mount(
  sessions = [
    session([FIRST_ID, "Login fix"]),
    session([SECOND_ID, "Dark mode"]),
  ],
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData<TaskList>(taskListQuery().queryKey, {
    tasks: [task(sessions)],
  });
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <ToasterMount />
        <Outlet />
      </>
    ),
  });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    validateSearch: validatePanelSearch,
    search: { middlewares: panelSearchMiddlewares },
    component: () => (
      <>
        <PasteToAgentContainer />
        <Outlet />
      </>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/sessions/$sessionId",
          component: () => <p>Session</p>,
        }),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [START] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    pathname: () => router.state.location.pathname,
    search: () => router.state.location.search,
  };
}

async function open(asked = request()) {
  const opener = renderHook(() => usePasteRequestActions()).result.current;
  actions = opener;
  act(() => {
    opener.open(asked);
  });
  return screen.findByRole("dialog");
}

it("shows nothing while nobody asked for a paste", async () => {
  mount();

  expect(await screen.findByText("Session")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("pastes into the session shown, shows it with the panel kept, closes and says it is not sent", async () => {
  host.paste.mockResolvedValue(null);
  const { pathname, search } = mount();
  await open();
  expect(screen.getByRole("radio", { name: /Login fix/u })).toBeChecked();

  fireEvent.click(screen.getByRole("radio", { name: /Dark mode/u }));
  fireEvent.click(screen.getByRole("button", { name: /^Paste/u }));

  expect(
    await screen.findByText('Pasted into "Dark mode"'),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "Not sent. Press Enter in the session when you are ready.",
    ),
  ).toBeInTheDocument();
  expect(host.paste).toHaveBeenCalledExactlyOnceWith({
    sessionId: SECOND_ID,
    text: TEXT,
  });
  expect(pathname()).toBe(`/tasks/${TASK_ID}/sessions/${SECOND_ID}`);
  expect(search()).toMatchObject({ doc: "docs/plan.md" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("says why the host refused and keeps the dialog open where it was", async () => {
  host.paste.mockRejectedValue(
    new ORPCError("SESSION.WAITING_FOR_INPUT", { status: 409 }),
  );
  const { pathname } = mount();
  await open();

  fireEvent.click(screen.getByRole("button", { name: /^Paste/u }));

  expect(
    await screen.findByText("This session is waiting for your answer."),
  ).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(pathname()).toBe(`/tasks/${TASK_ID}/sessions/${FIRST_ID}`);
});

it("says the text could not be pasted when the failure has no code", async () => {
  host.paste.mockRejectedValue(new Error("link lost"));
  mount();
  await open();

  fireEvent.click(screen.getByRole("button", { name: /^Paste/u }));

  expect(
    await screen.findByText("The text could not be pasted."),
  ).toBeInTheDocument();
  expect(
    screen.getByText("Check the session's prompt before you try again."),
  ).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("goes to a session waiting on a permission without pasting", async () => {
  const { pathname } = mount([
    session([FIRST_ID, "Login fix"]),
    session([SECOND_ID, "Dark mode"], "needs-input"),
  ]);
  await open();
  fireEvent.click(screen.getByRole("radio", { name: /Dark mode/u }));

  fireEvent.click(screen.getByRole("link", { name: "Go to the session" }));

  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${TASK_ID}/sessions/${SECOND_ID}`);
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.paste).not.toHaveBeenCalled();
  expect(screen.queryByText(/Pasted into/u)).not.toBeInTheDocument();
});

it("closes on Cancel", async () => {
  mount();
  await open();

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it("stays open while the paste is under way, then shows its outcome", async () => {
  const landing = Promise.withResolvers<null>();
  host.paste.mockReturnValue(landing.promise);
  const { pathname } = mount();
  const dialog = await open();
  fireEvent.click(screen.getByRole("radio", { name: /Dark mode/u }));
  fireEvent.click(screen.getByRole("button", { name: /^Paste/u }));
  await vi.waitFor(() => {
    expect(host.paste).toHaveBeenCalledOnce();
  });

  const cancel = screen.getByRole("button", { name: "Cancel" });
  expect(cancel).toBeDisabled();
  fireEvent.click(cancel);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  act(() => {
    landing.resolve(null);
  });

  expect(
    await screen.findByText('Pasted into "Dark mode"'),
  ).toBeInTheDocument();
  expect(pathname()).toBe(`/tasks/${TASK_ID}/sessions/${SECOND_ID}`);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("offers the live sessions of my tasks for a colleague's document and goes to the one chosen", async () => {
  host.paste.mockResolvedValue(null);
  const { pathname } = mount([
    session([FIRST_ID, "Login fix"]),
    { ...session([SECOND_ID, "Dark mode"]), state: "off" },
  ]);
  await open(request(OTHER_TASK_ID, "member"));

  expect(
    screen.getByRole("radio", { name: /^Login fix\s?· Fix the login$/u }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("radio", { name: /Dark mode/u }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Paste/u }));

  expect(
    await screen.findByText('Pasted into "Login fix"'),
  ).toBeInTheDocument();
  expect(host.paste).toHaveBeenCalledWith(
    expect.objectContaining({ sessionId: FIRST_ID }),
  );
  expect(pathname()).toBe(`/tasks/${TASK_ID}/sessions/${FIRST_ID}`);
});

it("has no session to paste into a colleague's document when none of mine is live", async () => {
  mount([{ ...session([FIRST_ID, "Login fix"]), state: "off" }]);
  await open(request(OTHER_TASK_ID, "member"));

  expect(screen.getByText("No session to paste into.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Paste/u })).toBeDisabled();
});

it("offers no session of another task for my own document missing from the list", async () => {
  mount();
  await open(request(OTHER_TASK_ID, "me"));

  expect(screen.getByText("No session to paste into.")).toBeInTheDocument();
  expect(
    screen.queryByRole("radio", { name: /Login fix/u }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Paste/u })).toBeDisabled();
});

it("starts from the shown session again when another paste is asked", async () => {
  mount();
  await open();
  fireEvent.click(screen.getByRole("radio", { name: /Dark mode/u }));

  await open(request());

  expect(screen.getByRole("radio", { name: /Login fix/u })).toBeChecked();
});
