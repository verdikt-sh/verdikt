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

const OTHER_ID = "0193f5a0-7c1e-7a00-8000-0000000000b2";

const host = vi.hoisted(() => ({
  listUnsent: vi.fn<(input: { orgId: string }) => Promise<UnsentList>>(),
  retryUnsent: vi.fn<(input: unknown) => Promise<null>>(),
  server: vi.fn<() => Promise<Server>>(),
  dismissUnsent: vi.fn<(input: unknown) => Promise<null>>(),
  check: vi.fn<(input: unknown) => Promise<null>>(),
  unsentText: vi.fn<(input: unknown) => Promise<{ text: string | null }>>(),
  notifyFailure: vi.fn<() => void>(),
  writeText: vi.fn<(text: string) => Promise<void>>(),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    server: { get: host.server, check: host.check },
    sync: {
      status: () => new Promise(() => undefined),
      listUnsent: host.listUnsent,
      retryUnsent: host.retryUnsent,
      dismissUnsent: host.dismissUnsent,
      unsentText: host.unsentText,
    },
  }),
);

vi.mock("~/lib/notify", () => ({ notifyFailure: host.notifyFailure }));

beforeEach(() => {
  host.notifyFailure.mockReset();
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
    tooLarge: null,
  };
}

async function mount(
  unsent: SyncUnsent,
  {
    connections = [CONNECTION],
    shown = NORTHWIND_ID,
    status = { state: "synced" },
    orgId = shown,
  }: {
    connections?: readonly ServerConnection[];
    shown?: string | null;
    status?: SyncStatus | null;
    orgId?: string | null;
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(serverQuery().queryKey, {
    connections: [...connections],
    shown,
  });
  const say = (next: SyncUnsent, state = status) => {
    if (state === null) {
      return;
    }
    queryClient.setQueryData(syncStatusQuery().queryKey, {
      orgId,
      status: state,
      unsent: next,
      unsentElsewhere: [],
      live: true,
      restored: null,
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
  await mount({ count: 0, waiting: 0, version: 0, trouble: false });

  expect(screen.getByText("Everything is sent")).toBeInTheDocument();
  expect(host.listUnsent).not.toHaveBeenCalled();
});

it("sends one change again, then drops its row and moves the focus to the next one", async () => {
  host.listUnsent.mockResolvedValue({ items: [comment(1), comment(2)] });
  const { say } = await mount({
    count: 2,
    waiting: 0,
    version: 1,
    trouble: false,
  });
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
    say({ count: 1, waiting: 0, version: 2, trouble: false });
  });

  await vi.waitFor(() => {
    expect(first).not.toBeInTheDocument();
  });
  const next = screen.getByRole("listitem", { name: "Comment: Question 2" });
  expect(within(next).getByRole("button", { name: "Copy text" })).toHaveFocus();
});

it("says it tried again when the change still does not leave", async () => {
  host.listUnsent.mockResolvedValue({ items: [comment(1)] });
  const { say } = await mount({
    count: 1,
    waiting: 0,
    version: 1,
    trouble: false,
  });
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
    say({ count: 1, waiting: 0, version: 2, trouble: false });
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
    { count: 2, waiting: 0, version: 1, trouble: false },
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
  await mount({ count: 1, waiting: 0, version: 1, trouble: false });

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
  await mount({ count: 1, waiting: 0, version: 1, trouble: false });

  fireEvent.click(await screen.findByRole("button", { name: "Copy text" }));

  expect(await screen.findByText("Copied")).toBeInTheDocument();
  expect(host.writeText).toHaveBeenCalledExactlyOnceWith("Question 1, in full");
});

it("offers to read the list again when it could not be read", async () => {
  host.listUnsent.mockRejectedValueOnce(new Error("no answer"));
  await mount({ count: 1, waiting: 0, version: 1, trouble: false });
  host.listUnsent.mockResolvedValue({ items: [comment(1)] });

  fireEvent.click(await screen.findByRole("button", { name: "Read again" }));

  expect(await screen.findByText("“Question 1”")).toBeInTheDocument();
});

it("keeps the rows under the line that says the server saves nothing, and counts both", async () => {
  host.listUnsent.mockResolvedValue({ items: [comment(1), comment(2)] });
  await mount({ count: 2, waiting: 10, version: 1, trouble: true });

  expect(await screen.findAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByRole("banner")).toHaveTextContent("Not sent12");
  const line = screen
    .getAllByRole("status")
    .find((each) => each.textContent.includes("trouble saving"));
  expect(line).toHaveTextContent("10 more changes wait on this device.");
  expect(
    screen.queryByRole("button", { name: "Retry all" }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    within(line ?? document.body).getByRole("button", { name: "Retry" }),
  );
  await vi.waitFor(() => {
    expect(host.retryUnsent).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND_ID,
      ids: null,
    });
  });
});

const NOTHING: SyncUnsent = {
  count: 0,
  waiting: 0,
  version: 0,
  trouble: false,
};

it.each<[SyncStatus, RegExp]>([
  [
    { state: "offline", waiting: 0, lastSyncedAt: null },
    /The server is out of reach/u,
  ],
  [{ state: "paused", waiting: 0 }, /Sync is paused/u],
])(
  "says nothing waits, without a spinner, while the sync is %o",
  async (status, said) => {
    await mount(NOTHING, { status });

    expect(screen.getByText("Nothing waits to be sent")).toBeInTheDocument();
    expect(screen.getByText(said)).toBeInTheDocument();
    expect(screen.queryByText("Sending…")).not.toBeInTheDocument();
    expect(screen.queryByText("Everything is sent")).not.toBeInTheDocument();
  },
);

it("goes on sending for the short grace before it says offline", async () => {
  const { say } = await mount(NOTHING, { status: { state: "syncing" } });

  act(() => {
    say(NOTHING, { state: "offline", waiting: 0, lastSyncedAt: null });
  });

  expect(screen.getByText("Sending…")).toBeInTheDocument();
});

it.each<[string, { status?: null; orgId?: string }]>([
  ["is not read yet", { status: null }],
  ["is of another organisation", { orgId: OTHER_ID }],
])(
  "claims nothing and counts nothing while the status %s",
  async (_when, held) => {
    await mount({ count: 3, waiting: 0, version: 1, trouble: false }, held);

    expect(screen.getByRole("banner")).toHaveTextContent(/^Not sent$/u);
    expect(screen.queryByText("Everything is sent")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Nothing waits to be sent"),
    ).not.toBeInTheDocument();
    expect(host.listUnsent).not.toHaveBeenCalled();
  },
);

it("says what waits for the server, and not that everything is sent", async () => {
  await mount(
    { count: 0, waiting: 3, version: 0, trouble: false },
    {
      connections: [{ ...CONNECTION, link: "unreachable" }],
      status: { state: "offline", waiting: 3, lastSyncedAt: null },
    },
  );

  expect(screen.getByRole("main")).toHaveTextContent(
    "3 changes wait on this device until the server is back.",
  );
  expect(screen.queryByText("Everything is sent")).not.toBeInTheDocument();
  expect(screen.getByRole("main")).not.toHaveTextContent("Not sent.");
});

it("lists a document over the limit with its size, where to open it and what to do, and no Retry", async () => {
  host.listUnsent.mockResolvedValue({
    items: [
      {
        ...comment(1),
        kind: "document",
        taskId: "rate",
        taskTitle: "Limit the rate",
        title: "report.pdf",
        path: ".verdikt/tasks/rate/report.pdf",
        reason: "too-large",
        retries: false,
        retryable: false,
        copies: false,
        tooLarge: { size: 32 * 1024 * 1024, maxBytes: 25 * 1024 * 1024 },
      },
    ],
  });
  await mount({ count: 1, waiting: 0, version: 1, trouble: false });

  const row = await screen.findByRole("listitem", { name: "report.pdf" });

  expect(row).toHaveTextContent(
    "It is 32 MB, over the 25 MB Northwind keeps. Make it smaller, or ask an admin to raise the limit.",
  );
  expect(
    within(row).getByRole("link", { name: "Open report.pdf" }),
  ).toBeInTheDocument();
  expect(within(row).queryByRole("button")).not.toBeInTheDocument();
});

it("tries everything again in one go, and tells of a failure once", async () => {
  host.listUnsent.mockResolvedValue({ items: [comment(1), comment(2)] });
  host.retryUnsent.mockRejectedValue(new Error("no answer"));
  await mount({ count: 2, waiting: 0, version: 1, trouble: false });

  fireEvent.click(await screen.findByRole("button", { name: "Retry all" }));

  await vi.waitFor(() => {
    expect(host.notifyFailure).toHaveBeenCalledTimes(1);
  });
  expect(host.retryUnsent).toHaveBeenCalledExactlyOnceWith({
    orgId: NORTHWIND_ID,
    ids: null,
  });
});

it("says Personal stays on the device while it is shown, and asks for no list", async () => {
  await mount(
    { count: 0, waiting: 0, version: 1, trouble: false },
    { shown: null },
  );

  expect(screen.getByText("Personal stays on this device")).toBeInTheDocument();
  expect(host.listUnsent).not.toHaveBeenCalled();
});

it("says it is sending, not that everything is sent, while a change is on its way", async () => {
  await mount(
    { count: 0, waiting: 0, version: 1, trouble: false },
    { status: { state: "syncing" } },
  );

  expect(screen.getByText("Sending…")).toBeInTheDocument();
  expect(screen.queryByText("Everything is sent")).not.toBeInTheDocument();
});

it("says it is sending while a restored server gets everything again", async () => {
  await mount(NOTHING, {
    status: {
      state: "uploading",
      again: true,
      tasks: { sent: 0, total: 0 },
      documents: { sent: 0, total: 0 },
      percent: 0,
    },
  });

  expect(screen.getByText("Sending…")).toBeInTheDocument();
  expect(screen.queryByText("Everything is sent")).not.toBeInTheDocument();
});

it("shows fifty changes at a time, and moves the focus to the first one added", async () => {
  host.listUnsent.mockResolvedValue({
    items: Array.from({ length: 60 }, (_item, index) => comment(index)),
  });
  await mount({ count: 60, waiting: 0, version: 1, trouble: false });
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
  const { say } = await mount({
    count: 1,
    waiting: 0,
    version: 1,
    trouble: false,
  });
  (await screen.findByRole("button", { name: "Retry" })).focus();

  act(() => {
    say({ count: 0, waiting: 0, version: 2, trouble: false });
  });

  expect(await screen.findByText("Everything is sent")).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(screen.getByRole("main")).toHaveFocus();
  });
});
