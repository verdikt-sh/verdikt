import type { ServerConnection, SyncUnsent, UnsentItem } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { seedCurrentConnection } from "~/__tests__/current-connection";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { NotSentCardContainer } from "~/features/settings/not-sent-card.container";
import { syncStatusQuery } from "~/lib/host-queries";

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
  never: () => new Promise(() => undefined),
  listUnsent: vi.fn<(input: unknown) => Promise<unknown>>(),
  retryUnsent: vi.fn<(input: unknown) => Promise<unknown>>(),
  server: vi.fn<() => Promise<unknown>>(),
  dismissUnsent: vi.fn<(input: unknown) => Promise<unknown>>(),
  check: vi.fn<(input: unknown) => Promise<unknown>>(),
  unsentText: vi.fn<(input: unknown) => Promise<unknown>>(),
  writeText: vi.fn<(text: string) => Promise<void>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { never } = host;
  const client = {
    server: {
      get: () => host.server(),
      check: (input: unknown) => host.check(input),
    },
    preference: { get: never },
    task: { list: never },
    sync: {
      status: never,
      listUnsent: (input: unknown) => host.listUnsent(input),
      retryUnsent: (input: unknown) => host.retryUnsent(input),
      dismissUnsent: (input: unknown) => host.dismissUnsent(input),
      unsentText: (input: unknown) => host.unsentText(input),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

beforeEach(() => {
  host.listUnsent.mockReset();
  host.retryUnsent.mockReset().mockResolvedValue(null);
  host.server.mockReset().mockImplementation(host.never);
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
    retries: true,
    retryable: true,
    copies: true,
    inside: 0,
  };
}

async function mount(
  unsent: SyncUnsent,
  connection: ServerConnection = CONNECTION,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  seedCurrentConnection(queryClient, connection);
  const say = (next: SyncUnsent) => {
    queryClient.setQueryData(syncStatusQuery().queryKey, {
      status: { state: "synced" },
      unsent: next,
      live: true,
      restored: null,
      pulled: 0,
      next: 1,
    });
  };
  say(unsent);
  const router = createRouter({
    routeTree: createRootRoute({ component: NotSentCardContainer }),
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

it("asks for nothing and shows nothing when everything was sent", async () => {
  await mount({ count: 0, version: 0, trouble: false });

  expect(
    screen.queryByRole("group", { name: "Not sent" }),
  ).not.toBeInTheDocument();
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
  await mount({ count: 2, version: 1, trouble: false }, unreachable);
  const card = screen.getByRole("group", { name: "Not sent" });
  expect(
    await screen.findAllByText(
      /You are offline. It leaves when the server is back./u,
    ),
  ).toHaveLength(2);
  expect(card).toHaveTextContent(
    "2 changes wait on this device until the server is back.",
  );
  const [retry] = screen.getAllByRole("button", { name: "Retry" });
  if (retry === undefined) throw new Error("no Retry");

  fireEvent.click(retry);
  await vi.waitFor(() => {
    expect(host.check).toHaveBeenCalledExactlyOnceWith({ orgId: NORTHWIND_ID });
  });

  await vi.waitFor(() => {
    expect(retry).not.toHaveAttribute("aria-busy");
  });
  expect(card).not.toHaveTextContent("Tried again");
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

it("shows one line, and no list, when the server saves nothing", async () => {
  host.listUnsent.mockResolvedValue({ items: [] });
  await mount({ count: 12, version: 1, trouble: true });

  const card = screen.getByRole("group", { name: "Not sent" });
  expect(card).toHaveTextContent("The server has trouble saving");
  expect(card).toHaveTextContent("12 changes wait on this device.");
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});
