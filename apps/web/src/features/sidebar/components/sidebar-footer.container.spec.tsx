import type {
  ServerConnection,
  SyncStatus,
  SyncUnsent,
  UnsentElsewhere,
} from "@repo/sdk";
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
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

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
  copiesConversations: true,
  deletesConversations: true,
  membersReadInsights: true,
} as const satisfies ServerConnection;

const host = vi.hoisted(() => ({
  setPreference: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    agentAccount: { overview: () => new Promise(() => undefined) },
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
      listUnsent: () => new Promise(() => undefined),
      disconnect: () => new Promise(() => undefined),
    },
    export: {
      run: () => new Promise(() => undefined),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

beforeAll(async () => {
  await import("~/features/sidebar/components/organisation-dropdown");
}, 60_000);

beforeEach(() => {
  host.setPreference.mockReset();
  host.setPreference.mockResolvedValue(null);
});

type Seed = {
  connection?: ServerConnection | null;
  status?: SyncStatus;
  unsent?: SyncUnsent;
  live?: boolean;
  orgId?: string | null;
  unsentElsewhere?: UnsentElsewhere[];
};

const OTHER_ID = "0193f5a0-7c1e-7a00-8000-0000000000b2";

const NOTHING_UNSENT: SyncUnsent = {
  count: 0,
  waiting: 0,
  version: 0,
  trouble: false,
};

async function mount(
  {
    connection,
    status,
    unsent = NOTHING_UNSENT,
    unsentElsewhere = [],
    live = true,
    orgId = connection?.orgId ?? null,
  }: Seed,
  at = "/settings",
) {
  const queryClient = new QueryClient();
  if (connection !== undefined) {
    seedCurrentConnection(queryClient, connection);
  }
  if (status !== undefined) {
    queryClient.setQueryData(syncStatusQuery().queryKey, {
      orgId,
      status,
      unsent,
      unsentElsewhere,
      live,
      restored: null,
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

it("says nothing of the shown organisation while the status is still of another one", async () => {
  await mount({
    connection: CONNECTION,
    status: { state: "synced" },
    unsent: { count: 4, waiting: 0, version: 1, trouble: false },
    orgId: OTHER_ID,
  });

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
      again: false,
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

it.each([
  [{ state: "synced" }, false, /^4 not sent/u],
  [{ state: "syncing" }, false, /^4 not sent/u],
  [{ state: "syncing" }, true, /^4 not sent/u],
  [{ state: "paused", waiting: 3 }, true, /^Sync paused/u],
] as const)(
  "with four changes not sent, a sync %o and trouble %s, says %s",
  async (status, trouble, label) => {
    await mount({
      connection: CONNECTION,
      status,
      unsent: { count: 4, waiting: 0, version: 1, trouble },
    });

    expect(shownStatus()).toMatch(label);
  },
);

it.each([
  [{ state: "synced" }, 0, /^Live updates off/u],
  [{ state: "syncing" }, 0, /^Live updates off/u],
  [{ state: "paused", waiting: 0 }, 0, /^Sync paused/u],
  [{ state: "synced" }, 1, /^1 not sent/u],
] as const)(
  "with the live updates off, a sync %o and %i change not sent, says %s",
  async (status, count, label) => {
    await mount({
      connection: CONNECTION,
      status,
      unsent: { count, waiting: 0, version: 1, trouble: false },
      unsentElsewhere: [],
      live: false,
    });

    expect(shownStatus()).toMatch(label);
  },
);

it("counts what failed and what waits together while the server is in trouble", async () => {
  await mount({
    connection: CONNECTION,
    status: { state: "synced" },
    unsent: { count: 3, waiting: 9, version: 1, trouble: true },
  });

  expect(shownStatus()).toBe("12 not sent");
});

it("keeps the menu to the spaces, whatever is not sent", async () => {
  await mount({
    connection: CONNECTION,
    status: { state: "synced" },
    unsent: { count: 6, waiting: 0, version: 1, trouble: false },
  });

  await openMenu(/^Northwind/u);

  expect(
    screen.getAllByRole("menuitem").map((entry) => entry.textContent),
  ).toEqual(["Join another organization"]);
});

it("says Syncing, never Synced, while the server is unreachable within the grace, then Offline", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { queryClient } = await mount({
    connection: CONNECTION,
    status: { state: "synced" },
  });

  act(() => {
    queryClient.setQueryData(syncStatusQuery().queryKey, {
      orgId: NORTHWIND_ID,
      status: { state: "offline", waiting: 2, lastSyncedAt: null },
      unsent: { count: 0, waiting: 2, version: 0, trouble: false },
      unsentElsewhere: [],
      live: true,
      restored: null,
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
        orgId: NORTHWIND_ID,
        status: state,
        unsent: { count: 0, waiting: 0, version: 0, trouble: false },
        unsentElsewhere: [],
        live: true,
        restored: null,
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
  await screen.findByRole("button", { name });
  fireEvent.pointerDown(screen.getByRole("button", { name }), {
    button: 0,
    ctrlKey: false,
  });
  await screen.findByRole("menu");
}

it("says an export is being written until it ends", async () => {
  const { queryClient } = await mount({
    connection: null,
    status: { state: "solo" },
  });
  const written = Promise.withResolvers<null>();
  void queryClient
    .getMutationCache()
    .build(queryClient, {
      mutationKey: orpc.export.run.mutationKey(),
      mutationFn: () => written.promise,
    })
    .execute(null);

  expect(await screen.findByText("Exporting…")).toBeInTheDocument();
  written.resolve(null);
  expect(await screen.findByText("Local only")).toBeInTheDocument();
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

it("stays on Insights when it switches to Personal, whose costs it shows", async () => {
  const { router } = await inNorthwindAndContoso(
    `/insights?period=7d&repo=widget&where=${JSON.stringify([{ by: "task", in: ["t1"] }])}`,
  );

  await openMenu(/Northwind/);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Personal" }));

  await waitFor(() => {
    expect(router.state.location.search).toEqual({ period: "7d" });
  });
  expect(router.state.location.pathname).toBe("/insights");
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
      toolConversations: [],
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
      toolConversations: [],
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
      toolConversations: [],
    } as never);
  });

  await openMenu(/Northwind/);

  expect(screen.queryByLabelText("Unread activity")).not.toBeInTheDocument();
  expect(screen.queryByLabelText(ELSEWHERE)).not.toBeInTheDocument();
});

it("says while Personal is shown that an organisation could not send, on its line and on the switcher", async () => {
  const { queryClient } = await mount({
    connection: CONNECTION,
    status: { state: "solo" },
    orgId: null,
    unsentElsewhere: [{ orgId: NORTHWIND_ID, count: 2 }],
  });
  act(() => {
    queryClient.setQueryData(serverQuery().queryKey, {
      connections: [CONNECTION],
      shown: null,
    });
  });

  expect(
    await screen.findByRole("img", { name: "Not sent in another space" }),
  ).toBeInTheDocument();
  await openMenu(/Personal/u);

  expect(
    screen.getByRole("menuitemradio", { name: /^Northwind\s*2 not sent$/u }),
  ).toBeInTheDocument();
});
