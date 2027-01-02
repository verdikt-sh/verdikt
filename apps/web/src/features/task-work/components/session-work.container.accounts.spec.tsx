import type { ScriptRun, Session, Task, TaskList } from "@repo/sdk";
import type {
  AgentAccountOverview,
  AgentAccountOverviewSnapshot,
} from "@repo/sdk/agent-account";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { forgetSignIns } from "~/__tests__/account-sign-ins";
import {
  account,
  HOME_ACCOUNT,
  overviewOf,
  sessionAccount,
  WORK_ACCOUNT,
} from "~/__tests__/agent-accounts";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { CONNECTED_TO_NORTHWIND, NORTHWIND_ID } from "~/__tests__/server-state";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { SessionWorkContainer } from "~/features/task-work/session-work.container";
import { agentAccountsQuery } from "~/lib/agent-accounts-query";
import { serverQuery, taskListQuery } from "~/lib/host-queries";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";

const SIGNED_OUT = account({ state: "signed-out" });

const host = vi.hoisted(() => ({
  signIn: vi.fn<(input: unknown) => Promise<null>>(),
  cancelSignIn: vi.fn<(input: unknown) => Promise<null>>(),
  signInChanges: vi.fn<() => Promise<unknown>>(),
  change: vi.fn<(input: unknown) => Promise<null>>(),
  choose: vi.fn<(input: unknown) => Promise<null>>(),
  turnSession: vi.fn<(input: unknown) => Promise<null>>(),
  launchRun: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/open-outside", () => ({ openOutside: vi.fn() }));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    task: { restoreRun: () => Promise.resolve({ run: null, next: 0 }) },
    flow: { run: () => Promise.resolve(null) },
    session: { turn: (input: unknown) => host.turnSession(input) },
    agentProvider: {
      find: () =>
        Promise.resolve({
          installation: { path: "/usr/local/bin/claude", version: "2.4.1" },
        }),
    },
    script: { get: () => host.launchRun() },
    agentAccount: {
      signIn: (input: unknown) => host.signIn(input),
      cancelSignIn: (input: unknown) => host.cancelSignIn(input),
      watchSignIn: () => host.signInChanges(),
      changeSpaceAccount: (input: unknown) => host.change(input),
      chooseForSession: (input: unknown) => host.choose(input),
    },
  };
  return fakeHost(client as never);
});

const LAUNCH_RUN: ScriptRun = {
  taskId: TASK_ID,
  script: "launch",
  repoName: "platform",
  worktree: "~/Verdikt/worktrees/platform/fix-the-login",
  file: ".verdikt/launch.sh",
  port: 4310,
  state: { status: "passed", question: null, runningSince: null, end: null },
  lines: [],
  dropped: 0,
  next: 0,
};

const SESSION: Session = {
  id: SESSION_ID,
  title: "Write the tests",
  status: "idle",
  markedUnread: false,
  state: "on",
  lastActiveAt: "2026-11-16T10:00:00.000Z",
  conversationMissing: false,
  agent: "claude",
};

const TASK: Task = {
  id: TASK_ID,
  title: "Fix the login",
  orgId: NORTHWIND_ID,
  pinned: false,
  pickedUp: null,
  sessions: [SESSION],
  repoName: "platform",
  branch: "ada/fix-the-login",
  worktree: {
    kind: "worktree",
    status: "ready",
    path: "/Users/me/Verdikt/worktrees/platform/fix-the-login",
    failure: null,
  },
  state: "on",
};

async function openSession(
  overview: AgentAccountOverview,
  session: Partial<Session> = {},
) {
  forgetSignIns(["work"]);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData<TaskList>(taskListQuery().queryKey, {
    tasks: [{ ...TASK, sessions: [{ ...SESSION, ...session }] }],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  queryClient.setQueryData(serverQuery().queryKey, CONNECTED_TO_NORTHWIND);
  const say = (shown: AgentAccountOverview): void => {
    queryClient.setQueryData<AgentAccountOverviewSnapshot>(
      agentAccountsQuery().queryKey,
      { overview: shown, next: 1 },
    );
  };
  say(overview);
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <header>
            <HeaderSlot name="actions" />
          </header>
          <Outlet />
        </HeaderSlotProvider>
      </TooltipProvider>
    ),
  });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: Outlet,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/sessions/$sessionId",
          component: () => (
            <SessionWorkContainer
              terminal={<p>The session terminal</p>}
              kept={<p>The last screen</p>}
            />
          ),
        }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/sessions/${SESSION_ID}`],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("banner");
  return {
    say: (shown: AgentAccountOverview) => {
      act(() => {
        say(shown);
      });
    },
  };
}

function waitingOn(
  waiting: "signed-out" | "not-chosen",
  work = SIGNED_OUT,
): AgentAccountOverview {
  return overviewOf({
    accounts: [HOME_ACCOUNT, work],
    spaces: {
      personal: HOME_ACCOUNT.id,
      [NORTHWIND_ID]: waiting === "not-chosen" ? null : work.id,
    },
    sessions: [
      sessionAccount({
        sessionId: SESSION_ID,
        nextAccountId: waiting === "not-chosen" ? null : work.id,
        waiting,
      }),
    ],
  });
}

function asking(): AgentAccountOverview {
  return overviewOf({
    spaces: { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: HOME_ACCOUNT.id },
    sessions: [
      sessionAccount({
        sessionId: SESSION_ID,
        accountId: WORK_ACCOUNT.id,
        nextAccountId: WORK_ACCOUNT.id,
        choice: {
          fromAccountId: WORK_ACCOUNT.id,
          toAccountId: HOME_ACCOUNT.id,
        },
      }),
    ],
  });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const call of Object.values(host)) {
    call.mockReset();
  }
  host.launchRun.mockResolvedValue(LAUNCH_RUN);
  host.signIn.mockResolvedValue(null);
  host.cancelSignIn.mockResolvedValue(null);
  host.change.mockResolvedValue(null);
  host.choose.mockResolvedValue(null);
  host.turnSession.mockResolvedValue(null);
  host.signInChanges.mockReturnValue(new Promise(() => undefined));
  return () => {
    vi.unstubAllGlobals();
  };
});

it("names the account the session runs on, not the one its space took since", async () => {
  await openSession(
    overviewOf({
      spaces: { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: HOME_ACCOUNT.id },
      sessions: [
        sessionAccount({
          sessionId: SESSION_ID,
          accountId: WORK_ACCOUNT.id,
          nextAccountId: HOME_ACCOUNT.id,
        }),
      ],
    }),
  );

  const label = await screen.findByRole("link", {
    name: "Claude account: robin@acme.example.com",
  });
  act(() => {
    label.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "Started with this account. Next start: robin@example.com.",
  );
  expect(screen.getByText("The session terminal")).toBeVisible();
});

it.each([WORK_ACCOUNT.id, null])(
  "says a session that keeps its account does, whatever its space uses (running on %s)",
  async (accountId) => {
    await openSession(
      overviewOf({
        spaces: { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: HOME_ACCOUNT.id },
        sessions: [
          sessionAccount({
            sessionId: SESSION_ID,
            accountId,
            nextAccountId: WORK_ACCOUNT.id,
          }),
        ],
      }),
    );

    const label = await screen.findByRole("link", {
      name: "Claude account: robin@acme.example.com",
    });
    act(() => {
      label.focus();
    });
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "This session keeps this account.",
    );
  },
);

it("keeps a session of a signed-out account waiting, and starts it once signed in", async () => {
  const { say } = await openSession(waitingOn("signed-out"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "robin@acme.example.com is signed out, so this session didn't start. Nothing is lost.",
  );
  expect(screen.getByText("The last screen")).toBeVisible();
  expect(screen.getByRole("link", { name: "Change account" })).toHaveAttribute(
    "href",
    "/settings/agents#space-accounts",
  );
  await userEvent.click(screen.getByRole("button", { name: "Sign in again" }));

  expect(host.signIn).toHaveBeenCalledExactlyOnceWith({ accountId: "work" });
  expect(
    screen.getByText("Finish in your browser. The session starts by itself."),
  ).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  say(overviewOf());
  expect(await screen.findByText("The session terminal")).toBeVisible();
});

it("cancels the sign-in from the session", async () => {
  await openSession(waitingOn("signed-out"));
  await userEvent.click(
    await screen.findByRole("button", { name: "Sign in again" }),
  );
  await waitFor(() => {
    expect(host.signInChanges).toHaveBeenCalledOnce();
  });

  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

  expect(host.cancelSignIn).toHaveBeenCalledExactlyOnceWith({
    accountId: "work",
  });
  expect(screen.getByRole("button", { name: "Sign in again" })).toBeVisible();
});

it.each([
  [
    { kind: "failed", reason: "timed-out", email: null },
    "The sign-in didn't finish.",
  ],
  [
    {
      kind: "failed",
      reason: "other-account",
      email: "robin@globex.example.com",
    },
    "The browser signed in robin@globex.example.com, not robin@acme.example.com.",
  ],
])("says why the sign-in of the session failed: %o", async (change, text) => {
  async function* told() {
    yield await Promise.resolve(change);
  }
  host.signInChanges.mockResolvedValue(told());
  await openSession(waitingOn("signed-out"));

  await userEvent.click(
    await screen.findByRole("button", { name: "Sign in again" }),
  );

  expect(await screen.findByText(text)).toBeVisible();
  expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
});

it("lets a session without an account choose one, for its whole space", async () => {
  await openSession(waitingOn("not-chosen", WORK_ACCOUNT));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Northwind has no Claude account yet, so this session didn't start.",
  );

  await userEvent.click(
    screen.getByRole("button", { name: "Choose an account" }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Which Claude account for Northwind?",
  });
  await userEvent.click(
    within(dialog).getByRole("radio", { name: "robin@acme.example.com" }),
  );
  await userEvent.click(
    within(dialog).getByRole("button", { name: /^Resume/u }),
  );

  await waitFor(() => {
    expect(host.change).toHaveBeenCalledExactlyOnceWith({
      spaceId: NORTHWIND_ID,
      accountId: "work",
      running: "keep",
    });
  });
});

it("asks which account before it resumes a session of a space without one", async () => {
  await openSession(
    overviewOf({
      spaces: { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: null },
    }),
    { state: "off" },
  );

  await userEvent.click(await screen.findByRole("button", { name: "Resume" }));
  expect(host.turnSession).not.toHaveBeenCalled();
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(
    within(dialog).getByRole("radio", { name: "robin@example.com" }),
  );
  await userEvent.click(
    within(dialog).getByRole("button", { name: /^Resume/u }),
  );

  await waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledOnce();
  });
});

it.each([
  ["Keep robin@acme.example.com", WORK_ACCOUNT.id],
  ["Switch to robin@example.com", HOME_ACCOUNT.id],
])("asks a running session which account it takes: %s", async (name, id) => {
  await openSession(asking());

  expect(await screen.findByText("The session terminal")).toBeVisible();
  expect(screen.getByText("Which account for this session?")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name }));

  await waitFor(() => {
    expect(host.choose).toHaveBeenCalledExactlyOnceWith({
      sessionId: SESSION_ID,
      accountId: id,
    });
  });
  expect(
    screen.queryByText("Which account for this session?"),
  ).not.toBeInTheDocument();
});

it("warns that switching interrupts the reply under way", async () => {
  await openSession(asking(), { status: "working" });

  expect(
    await screen.findByText("Switching interrupts its reply."),
  ).toBeInTheDocument();
});

it("resumes a session of an agent without accounts at once, and names no account", async () => {
  await openSession(
    overviewOf({
      spaces: { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: null },
    }),
    { state: "off", agent: "codex" },
  );

  await userEvent.click(await screen.findByRole("button", { name: "Resume" }));

  await waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledOnce();
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: /account:/u }),
  ).not.toBeInTheDocument();
});
