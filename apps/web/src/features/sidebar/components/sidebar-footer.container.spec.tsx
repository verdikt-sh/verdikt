import type { ServerConnection, SyncStatus } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { seedCurrentConnection } from "~/__tests__/current-connection";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { TooltipProvider } from "~/components/ui/tooltip";
import { SidebarFooterContainer } from "~/features/sidebar/sidebar-footer.container";
import { orpc } from "~/lib/host";
import {
  preferencesQuery,
  serverQuery,
  syncStatusQuery,
  taskListQuery,
  unreadCommentsQuery,
} from "~/lib/host-queries";
import { notify, notifyWithAction } from "~/lib/notify";

const CONNECTION = {
  orgId: NORTHWIND_ID,
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: null },
  link: "reachable",
  incompatibility: null,
  copiesConversations: false,
} as const satisfies ServerConnection;

const host = vi.hoisted(() => ({
  run: vi.fn<() => Promise<unknown>>(),
  reveal: vi.fn<(input: unknown) => Promise<unknown>>(),
  setPreference: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: { get: () => new Promise(() => undefined) },
    insights: { watchStorageStatus: () => new Promise(() => undefined) },
    preference: {
      get: () => new Promise(() => undefined),
      set: (input: unknown) => host.setPreference(input),
    },
    team: { pickUp: () => new Promise(() => undefined) },
    task: {
      list: () => new Promise(() => undefined),
      create: () => new Promise(() => undefined),
    },
    comment: { listUnread: () => new Promise(() => undefined) },
    sync: {
      status: () => new Promise(() => undefined),
      disconnect: () => new Promise(() => undefined),
    },
    export: {
      run: () => host.run(),
      reveal: (input: unknown) => host.reveal(input),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  const shown = vi.fn();
  return {
    notify: shown,
    notifyWithAction: vi.fn(),
    notifyFailure: failureNoticeOn(shown),
  };
});

beforeEach(() => {
  host.run.mockReset();
  host.reveal.mockReset();
  host.setPreference.mockReset();
  host.setPreference.mockResolvedValue(null);
  vi.mocked(notify).mockReset();
  vi.mocked(notifyWithAction).mockReset();
});

type Seed = {
  connection?: ServerConnection | null;
  status?: SyncStatus;
};

async function mount({ connection, status }: Seed, at = "/settings") {
  const queryClient = new QueryClient();
  if (connection !== undefined) {
    seedCurrentConnection(queryClient, connection);
  }
  if (status !== undefined) {
    queryClient.setQueryData(syncStatusQuery().queryKey, {
      status,
      pulled: 0,
      next: 1,
    });
  }
  const router = createRouter({
    routeTree: createRootRoute({ component: SidebarFooterContainer }),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  await act(() => router.load());
  return { queryClient, view, router };
}

function shownStatus(): string | null {
  return screen.queryByTitle(/verdikt\.northwind\.dev$/u)?.textContent ?? null;
}

afterEach(() => {
  vi.useRealTimers();
});

it("shows nothing until it knows the server", async () => {
  const { view } = await mount({ status: { state: "solo" } });

  expect(view.container).toBeEmptyDOMElement();
});

it("says the work is local only without a server", async () => {
  await mount({ connection: null, status: { state: "solo" } });

  expect(screen.getByText("Local only")).toBeInTheDocument();
});

it("shows the organisation with no status until the status is read", async () => {
  await mount({ connection: CONNECTION });

  expect(screen.getByText("Northwind")).toBeInTheDocument();
  expect(shownStatus()).toBeNull();
});

it("shows no status while the host still says solo", async () => {
  await mount({ connection: CONNECTION, status: { state: "solo" } });

  expect(screen.getByText("Northwind")).toBeInTheDocument();
  expect(shownStatus()).toBeNull();
});

it.each([
  [{ state: "synced" } as const, "Synced"],
  [{ state: "paused", waiting: 3 } as const, "Sync paused"],
  [
    {
      state: "uploading",
      tasks: { sent: 25, total: 65 },
      documents: { sent: 90, total: 236 },
      percent: 38,
    } as const,
    "Uploading 38%",
  ],
])("shows the organisation with the status %o", async (status, label) => {
  await mount({ connection: CONNECTION, status });

  expect(screen.getByText("Northwind")).toBeInTheDocument();
  expect(shownStatus()).toBe(label);
});

it("says Syncing, never Synced, while the server is unreachable within the grace, then Offline", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { queryClient } = await mount({
    connection: CONNECTION,
    status: { state: "synced" },
  });

  act(() => {
    queryClient.setQueryData(syncStatusQuery().queryKey, {
      status: { state: "offline", waiting: 0, lastSyncedAt: null },
      pulled: 0,
      next: 2,
    });
  });
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(shownStatus()).toBe("Syncing");

  act(() => {
    vi.advanceTimersByTime(2000);
  });
  expect(shownStatus()).toBe("Offline");
});

it("keeps Syncing shown for 400 ms before Synced", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { queryClient } = await mount({
    connection: CONNECTION,
    status: { state: "synced" },
  });

  const seen = (state: SyncStatus, next: number) => {
    act(() => {
      queryClient.setQueryData(syncStatusQuery().queryKey, {
        status: state,
        pulled: 0,
        next,
      });
    });
  };
  seen({ state: "syncing" }, 2);
  await waitFor(() => {
    expect(shownStatus()).toBe("Syncing");
  });
  seen({ state: "synced" }, 3);
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(shownStatus()).toBe("Syncing");

  act(() => {
    vi.advanceTimersByTime(400);
  });
  expect(shownStatus()).toBe("Synced");
});

async function openMenu(name: RegExp) {
  fireEvent.pointerDown(await screen.findByRole("button", { name }), {
    button: 0,
    ctrlKey: false,
  });
  await screen.findByRole("menu");
}

async function exportFromTheMenu() {
  await openMenu(/^Personal/);
  fireEvent.click(screen.getByRole("menuitem", { name: "Export a copy" }));
}

it("says an export is being written until it ends", async () => {
  const written = Promise.withResolvers<unknown>();
  host.run.mockReturnValue(written.promise);
  await mount({ connection: null, status: { state: "solo" } });

  await exportFromTheMenu();

  expect(await screen.findByText("Exporting…")).toBeInTheDocument();
  written.resolve({ name: "copy.zip", shownPath: "~/Downloads/copy.zip" });
  expect(await screen.findByText("Local only")).toBeInTheDocument();
});

it("exports a copy from the footer without a server, then shows it in Finder from the toast", async () => {
  const name = "verdikt-export-2026-11-13.zip";
  host.run.mockResolvedValue({ name, shownPath: `~/Downloads/${name}` });
  host.reveal.mockResolvedValue(null);
  await mount({ connection: null, status: { state: "solo" } });

  await exportFromTheMenu();

  await waitFor(() => {
    expect(notifyWithAction).toHaveBeenCalledWith("EXPORT.DONE", {
      values: { file: `~/Downloads/${name}` },
      onAction: expect.any(Function),
    });
  });
  vi.mocked(notifyWithAction).mock.calls[0]?.[1].onAction();
  await waitFor(() => {
    expect(host.reveal).toHaveBeenCalledWith({ name });
  });
});

it("says an export that is no longer in Downloads by its code", async () => {
  const name = "verdikt-export-2026-11-13.zip";
  const { ORPCError } = await import("@orpc/client");
  host.run.mockResolvedValue({ name, shownPath: `~/Downloads/${name}` });
  host.reveal.mockRejectedValue(
    new ORPCError("EXPORT.NOT_FOUND", { status: 404 }),
  );
  await mount({ connection: null, status: { state: "solo" } });

  await exportFromTheMenu();
  await waitFor(() => {
    expect(notifyWithAction).toHaveBeenCalledOnce();
  });
  vi.mocked(notifyWithAction).mock.calls[0]?.[1].onAction();

  await waitFor(() => {
    expect(notify).toHaveBeenCalledWith("EXPORT.NOT_FOUND");
  });
});

it("offers no export once connected", async () => {
  await mount({ connection: CONNECTION, status: { state: "synced" } });
  await openMenu(/Northwind/);

  expect(
    screen.queryByRole("menuitem", { name: "Export a copy" }),
  ).not.toBeInTheDocument();
});

const ELSEWHERE = "Unread activity in another space";

const CONTOSO = {
  ...CONNECTION,
  orgId: "0193f5a0-7c1e-7a00-8000-000000000002",
  organisation: { name: "Contoso" },
};

async function inNorthwindAndContoso(at?: string) {
  const mounted = await mount(
    { connection: CONNECTION, status: { state: "synced" } },
    at,
  );
  act(() => {
    mounted.queryClient.setQueryData(serverQuery().queryKey, {
      connections: [CONNECTION, CONTOSO],
      shown: CONNECTION.orgId,
    });
  });
  return mounted;
}

it("switches to another organisation from the footer, and shows it", async () => {
  const { queryClient, router } = await inNorthwindAndContoso();

  await openMenu(/Northwind/);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Contoso" }));

  await waitFor(() => {
    expect(host.setPreference).toHaveBeenCalledWith({
      name: "currentOrganisation",
      value: CONTOSO.orgId,
    });
  });
  expect(
    queryClient.getQueryData(preferencesQuery().queryKey)?.currentOrganisation,
  ).toBe(CONTOSO.orgId);
  await waitFor(() => {
    expect(router.state.location.pathname).toBe("/");
  });
  expect(screen.getByRole("button", { name: /Contoso/ })).toBeInTheDocument();
});

it("stays on Insights when it switches to another organisation, with its tab and period but every repo and member", async () => {
  const { router } = await inNorthwindAndContoso(
    "/insights?period=7d&repo=widget&member=lea",
  );

  await openMenu(/Northwind/);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Contoso" }));

  await waitFor(() => {
    expect(router.state.location.search).toEqual({ period: "7d" });
  });
  expect(router.state.location.pathname).toBe("/insights");
});

it("leaves Insights for the home page when it switches to Personal", async () => {
  const { router } = await inNorthwindAndContoso("/insights");

  await openMenu(/Northwind/);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Personal" }));

  await waitFor(() => {
    expect(router.state.location.pathname).toBe("/");
  });
});

it.each([
  ["owner", 1],
  ["admin", 1],
  ["member", 0],
] as const)("offers Insights to %s: %i entry", async (role, entries) => {
  await mount({
    connection: { ...CONNECTION, account: { ...CONNECTION.account, role } },
    status: { state: "synced" },
  });

  await openMenu(/Northwind/);

  expect(screen.queryAllByRole("menuitem", { name: /^Insights/ })).toHaveLength(
    entries,
  );
});

it("shows an organisation being left as Leaving… in the footer's menu", async () => {
  const { queryClient } = await inNorthwindAndContoso();
  void queryClient
    .getMutationCache()
    .build(queryClient, {
      mutationKey: orpc.sync.disconnect.mutationKey(),
      mutationFn: () => new Promise(() => undefined),
    })
    .execute(CONTOSO.orgId);

  await openMenu(/Northwind/);

  expect(
    await screen.findByRole("menuitemradio", { name: /Contoso\s*Leaving…/u }),
  ).toHaveAttribute("aria-disabled", "true");
});

it("shows Personal in the footer once switched to it", async () => {
  await inNorthwindAndContoso();

  await openMenu(/Northwind/);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Personal" }));

  expect(
    await screen.findByRole("button", { name: "Personal" }),
  ).toBeInTheDocument();
});

type TaskSeed = {
  id: string;
  orgId: string | null;
  sessions?: readonly { status: string; markedUnread?: boolean }[];
};

function unreadTask({ id, orgId, sessions = [] }: TaskSeed) {
  return {
    id,
    orgId,
    worktree: { status: "ready" },
    sessions: sessions.map(({ status, markedUnread = false }, index) => ({
      id: `${id.slice(0, -1)}${index + 5}`,
      status,
      markedUnread,
    })),
  };
}

it("marks another organisation where a comment waits unread, not the shown one", async () => {
  const { queryClient } = await inNorthwindAndContoso();
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [
        unreadTask({
          id: "0190a3c2-7b1e-7c00-8000-000000000001",
          orgId: NORTHWIND_ID,
        }),
        unreadTask({
          id: "0190a3c2-7b1e-7c00-8000-000000000002",
          orgId: CONTOSO.orgId,
        }),
      ],
      flowConversations: [],
    } as never);
    queryClient.setQueryData(unreadCommentsQuery().queryKey, {
      threads: [
        { taskId: "0190a3c2-7b1e-7c00-8000-000000000001", unread: 1 },
        { taskId: "0190a3c2-7b1e-7c00-8000-000000000002", unread: 2 },
      ],
    } as never);
  });

  await openMenu(/Northwind/);

  expect(screen.getAllByLabelText("Unread activity")).toHaveLength(1);
  expect(
    screen.getByRole("menuitemradio", { name: /^Contoso/ }),
  ).toContainElement(screen.getByLabelText("Unread activity"));
});

it("marks each other space where a session waits on me, Personal included, and the footer with them", async () => {
  const { queryClient } = await inNorthwindAndContoso();
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [
        unreadTask({
          id: "0190a3c2-7b1e-7c00-8000-000000000001",
          orgId: NORTHWIND_ID,
          sessions: [{ status: "needs-input" }],
        }),
        unreadTask({
          id: "0190a3c2-7b1e-7c00-8000-000000000002",
          orgId: CONTOSO.orgId,
          sessions: [{ status: "needs-input" }],
        }),
        unreadTask({
          id: "0190a3c2-7b1e-7c00-8000-000000000003",
          orgId: null,
          sessions: [{ status: "idle", markedUnread: true }],
        }),
      ],
      flowConversations: [],
    } as never);
  });

  expect(
    await screen.findByRole("button", { name: /Northwind/ }),
  ).toContainElement(screen.getByLabelText(ELSEWHERE));
  await openMenu(/Northwind/);

  expect(screen.getAllByLabelText("Unread activity")).toHaveLength(2);
  expect(
    screen.getByRole("menuitemradio", { name: /^Personal/ }),
  ).toHaveAccessibleName(/^Personal\s*Unread activity$/u);
  expect(
    screen.getByRole("menuitemradio", { name: /^Contoso/ }),
  ).toHaveAccessibleName(/^Contoso\s*Unread activity$/u);
});

it("marks no space for a session that failed or only works, nor the footer", async () => {
  const { queryClient } = await inNorthwindAndContoso();
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [
        unreadTask({
          id: "0190a3c2-7b1e-7c00-8000-000000000002",
          orgId: CONTOSO.orgId,
          sessions: [{ status: "failed" }],
        }),
        unreadTask({
          id: "0190a3c2-7b1e-7c00-8000-000000000003",
          orgId: null,
          sessions: [{ status: "working" }],
        }),
      ],
      flowConversations: [],
    } as never);
  });

  await openMenu(/Northwind/);

  expect(screen.queryByLabelText("Unread activity")).not.toBeInTheDocument();
  expect(screen.queryByLabelText(ELSEWHERE)).not.toBeInTheDocument();
});
