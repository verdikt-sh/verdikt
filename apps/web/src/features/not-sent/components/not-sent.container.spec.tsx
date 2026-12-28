import type {
  Server,
  ServerConnection,
  SyncStatus,
  SyncUnsent,
  UnsentItem,
  UnsentList,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NORTHWIND_ID } from "~/__tests__/server-state";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { NotSentContainer } from "~/features/not-sent/not-sent.container";
import { serverQuery, syncStatusQuery } from "~/lib/host-queries";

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

const CONTOSO_ID = "0193f5a0-7c1e-7a00-8000-0000000000c0";

const CONTOSO = {
  ...CONNECTION,
  orgId: CONTOSO_ID,
  organisation: { name: "Contoso" },
} as const satisfies ServerConnection;

const host = vi.hoisted(() => ({
  listUnsent: vi.fn<(input: { orgId: string }) => Promise<UnsentList>>(),
  retryUnsent: vi.fn<(input: unknown) => Promise<null>>(),
  server: vi.fn<() => Promise<Server>>(),
  dismissUnsent: vi.fn<(input: unknown) => Promise<null>>(),
  check: vi.fn<(input: unknown) => Promise<null>>(),
  unsentText: vi.fn<(input: unknown) => Promise<{ text: string | null }>>(),
  writeText: vi.fn<(text: string) => Promise<void>>(),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    server: { get: host.server, check: host.check },
    sync: {
      listUnsent: host.listUnsent,
      retryUnsent: host.retryUnsent,
      dismissUnsent: host.dismissUnsent,
      unsentText: host.unsentText,
    },
  }),
);

beforeEach(() => {
  host.listUnsent.mockReset();
  host.retryUnsent.mockReset().mockResolvedValue(null);
  host.server.mockReset().mockReturnValue(new Promise(() => undefined));
  host.dismissUnsent.mockReset().mockResolvedValue(null);
  host.check.mockReset().mockResolvedValue(null);
  host.unsentText.mockReset();
  host.writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: host.writeText },
  });
});

function comment(index: number): UnsentItem {
  return {
    id: `c${String(index)}`,
    kind: "comment",
    rowId: `c${String(index)}`,
    taskId: null,
    taskTitle: null,
    title: `Question ${String(index)}`,
    path: null,
    threadId: null,
    deleted: false,
    reason: "server-error",
    since: "2026-11-14T10:00:00.000Z",
    nextAttemptAt: null,
    retries: true,
    retryable: true,
    copies: true,
    inside: 0,
  };
}

async function mount(
  unsent: SyncUnsent,
  {
    connections = [CONNECTION],
    shown = NORTHWIND_ID,
    status = { state: "synced" },
  }: {
    connections?: readonly ServerConnection[];
    shown?: string | null;
    status?: SyncStatus;
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(serverQuery().queryKey, {
    connections: [...connections],
    shown,
  });
  const say = (next: SyncUnsent) => {
    queryClient.setQueryData(syncStatusQuery().queryKey, {
      status,
      unsent: next,
      live: true,
      pulled: 0,
      next: 1,
    });
  };
  say(unsent);
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <HeaderSlotProvider>
          <header>
            <HeaderSlot name="title" />
            <HeaderSlot name="actions" />
          </header>
          <NotSentContainer />
        </HeaderSlotProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(() => router.load());
  return { say };
}

it("says everything is sent, and asks for no list", async () => {
  await mount({ count: 0, version: 0, trouble: false });

  expect(screen.getByText("Everything is sent")).toBeInTheDocument();
  expect(host.listUnsent).not.toHaveBeenCalled();
});

it("sends one change again, then drops its row and moves the focus to the next one", async () => {
  host.listUnsent.mockResolvedValue({ items: [comment(1), comment(2)] });
  const { say } = await mount({ count: 2, version: 1, trouble: false });
  const first = await screen.findByRole("listitem", {
    name: "Comment: Question 1",
  });
  const retry = within(first).getByRole("button", { name: "Retry" });
  retry.focus();
  fireEvent.click(retry);
  await vi.waitFor(() => {
    expect(retry).toHaveAttribute("aria-busy", "true");
  });
  expect(host.retryUnsent).toHaveBeenCalledExactlyOnceWith({
    orgId: NORTHWIND_ID,
    ids: ["c1"],
  });

  host.listUnsent.mockResolvedValue({ items: [comment(2)] });
  act(() => {
    say({ count: 1, version: 2, trouble: false });
  });

  await vi.waitFor(() => {
    expect(first).not.toBeInTheDocument();
  });
  const next = screen.getByRole("listitem", { name: "Comment: Question 2" });
  expect(within(next).getByRole("button", { name: "Copy text" })).toHaveFocus();
});

it("says it tried again when the change still does not leave", async () => {
  host.listUnsent.mockResolvedValue({ items: [comment(1)] });
  const { say } = await mount({ count: 1, version: 1, trouble: false });
  await screen.findByText("“Question 1”");
  expect(
    screen.queryByRole("button", { name: "Retry all" }),
  ).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await vi.waitFor(() => {
    expect(host.retryUnsent).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND_ID,
      ids: ["c1"],
    });
  });
  act(() => {
    say({ count: 1, version: 2, trouble: false });
  });

  expect(await screen.findByText("Tried again just now.")).toBeInTheDocument();
});

it("says offline on Retry without the server, and never that it tried", async () => {
  const unreachable = { ...CONNECTION, link: "unreachable" } as const;
  host.listUnsent.mockResolvedValue({ items: [comment(1), comment(2)] });
  host.server.mockResolvedValue({
    connections: [unreachable],
    shown: NORTHWIND_ID,
  });
  await mount(
    { count: 2, version: 1, trouble: false },
    { connections: [unreachable] },
  );
  expect(
    await screen.findAllByText(
      /You are offline. It leaves when the server is back./u,
    ),
  ).toHaveLength(2);
  expect(
    screen.queryByRole("button", { name: "Retry all" }),
  ).not.toBeInTheDocument();
  const [retry] = screen.getAllByRole("button", { name: "Retry" });
  if (retry === undefined) throw new Error("no Retry");

  fireEvent.click(retry);
  await vi.waitFor(() => {
    expect(host.check).toHaveBeenCalledExactlyOnceWith({ orgId: NORTHWIND_ID });
  });

  await vi.waitFor(() => {
    expect(retry).not.toHaveAttribute("aria-busy");
  });
  expect(screen.getByRole("main")).not.toHaveTextContent("Tried again");
});

it("dismisses a change nothing can send again once confirmed, and offers no Retry for it", async () => {
  host.listUnsent.mockResolvedValue({
    items: [
      {
        ...comment(1),
        reason: "overtaken",
        retries: false,
        retryable: false,
      },
    ],
  });
  await mount({ count: 1, version: 1, trouble: false });

  fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
  const dialog = await screen.findByRole("dialog");
  expect(host.dismissUnsent).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: /^Dismiss/u }));

  await vi.waitFor(() => {
    expect(host.dismissUnsent).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND_ID,
      id: "c1",
    });
  });
  expect(
    screen.queryByRole("button", { name: /^Retry/u }),
  ).not.toBeInTheDocument();
});

it("copies the whole text the host kept", async () => {
  host.listUnsent.mockResolvedValue({ items: [comment(1)] });
  host.unsentText.mockResolvedValue({ text: "Question 1, in full" });
  await mount({ count: 1, version: 1, trouble: false });

  fireEvent.click(await screen.findByRole("button", { name: "Copy text" }));

  expect(await screen.findByText("Copied")).toBeInTheDocument();
  expect(host.writeText).toHaveBeenCalledExactlyOnceWith("Question 1, in full");
});

it("offers to read the list again when it could not be read", async () => {
  host.listUnsent.mockRejectedValueOnce(new Error("no answer"));
  await mount({ count: 1, version: 1, trouble: false });
  host.listUnsent.mockResolvedValue({ items: [comment(1)] });

  fireEvent.click(await screen.findByRole("button", { name: "Read again" }));

  expect(await screen.findByText("“Question 1”")).toBeInTheDocument();
});

it("shows one line with its Retry, and no list, when the server saves nothing", async () => {
  host.listUnsent.mockResolvedValue({ items: [] });
  await mount({ count: 12, version: 1, trouble: true });

  const page = screen.getByRole("main", { name: "Not sent" });
  expect(page).toHaveTextContent("The server has trouble saving");
  expect(page).toHaveTextContent("12 changes wait on this device.");
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  fireEvent.click(within(page).getByRole("button", { name: "Retry" }));
  await vi.waitFor(() => {
    expect(host.retryUnsent).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND_ID,
      ids: null,
    });
  });
});

it("says what waits for the server, and not that everything is sent", async () => {
  await mount(
    { count: 0, version: 0, trouble: false },
    {
      connections: [{ ...CONNECTION, link: "unreachable" }],
      status: { state: "offline", waiting: 3, lastSyncedAt: null },
    },
  );

  expect(screen.getByRole("main")).toHaveTextContent(
    "3 changes wait on this device until the server is back.",
  );
  expect(screen.queryByText("Everything is sent")).not.toBeInTheDocument();
});

it("lists every connected organization, the shown one first, and retries them all", async () => {
  const lists: Record<string, UnsentItem[]> = {
    [CONTOSO_ID]: [comment(1), comment(2)],
    [NORTHWIND_ID]: [
      { ...comment(3), taskId: "rate", taskTitle: "Limit the rate" },
    ],
  };
  host.listUnsent.mockImplementation(({ orgId }) =>
    Promise.resolve({ items: lists[orgId] ?? [] }),
  );
  await mount(
    { count: 1, version: 1, trouble: false },
    { connections: [CONTOSO, CONNECTION] },
  );

  const regions = await screen.findAllByRole("region");
  expect(regions.map((region) => region.textContent)).toEqual([
    expect.stringMatching(/^Limit the rateNorthwind/u),
    expect.stringMatching(/^Outside a taskContoso/u),
  ]);
  expect(screen.getByRole("banner")).toHaveTextContent("Not sent3");
  fireEvent.click(screen.getByRole("button", { name: "Retry all" }));
  await vi.waitFor(() => {
    expect(host.retryUnsent).toHaveBeenCalledTimes(2);
  });
  expect(host.retryUnsent.mock.calls).toEqual([
    [{ orgId: NORTHWIND_ID, ids: null }],
    [{ orgId: CONTOSO_ID, ids: null }],
  ]);
});

it("lists what the one organization lacks while Personal is shown, and says it tried again", async () => {
  host.listUnsent.mockResolvedValue({ items: [comment(1)] });
  const { say } = await mount(
    { count: 0, version: 1, trouble: false },
    { shown: null },
  );
  await screen.findByText("“Question 1”");

  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await vi.waitFor(() => {
    expect(host.retryUnsent).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND_ID,
      ids: ["c1"],
    });
  });
  act(() => {
    say({ count: 0, version: 2, trouble: false });
  });

  expect(await screen.findByText("Tried again just now.")).toBeInTheDocument();
});

it("shows fifty changes at a time, and moves the focus to the first one added", async () => {
  host.listUnsent.mockResolvedValue({
    items: Array.from({ length: 60 }, (_item, index) => comment(index)),
  });
  await mount({ count: 60, version: 1, trouble: false });
  expect(await screen.findAllByRole("listitem")).toHaveLength(50);

  fireEvent.click(screen.getByRole("button", { name: "Show more" }));

  const rows = screen.getAllByRole("listitem");
  expect(rows).toHaveLength(60);
  expect(
    within(rows[50] ?? document.body).getByRole("button", {
      name: "Copy text",
    }),
  ).toHaveFocus();
  expect(
    screen.queryByRole("button", { name: "Show more" }),
  ).not.toBeInTheDocument();
});

it("gives the focus to the page once the last change left", async () => {
  host.listUnsent.mockResolvedValue({ items: [comment(1)] });
  const { say } = await mount({ count: 1, version: 1, trouble: false });
  (await screen.findByRole("button", { name: "Retry" })).focus();

  act(() => {
    say({ count: 0, version: 2, trouble: false });
  });

  expect(await screen.findByText("Everything is sent")).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(screen.getByRole("main")).toHaveFocus();
  });
});
