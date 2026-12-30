import type { Server, ServerConnection } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { NORTHWIND_ID, preferencesShowing } from "~/__tests__/server-state";
import { useDocLinkTarget, useResolveDocLink } from "~/api/doc-link.queries";
import type { DocLink } from "~/lib/doc-link";
import { orpc } from "~/lib/host";

const MINE = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d";
const ALANS = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8e";
const UNKNOWN = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8f";
const SERVER = "https://verdikt.northwind.dev";
const PLAN = ".verdikt/tasks/speed-up/plan.md";
const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  list: vi.fn<() => Promise<unknown>>(),
  checkPaths: vi.fn<(input: unknown) => Promise<unknown>>(),
  task: vi.fn<(input: unknown) => Promise<unknown>>(),
  readDocument: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: { get: () => host.get() },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: NORTHWIND }),
    },
    task: { list: () => host.list() },
    document: { checkPaths: (input: unknown) => host.checkPaths(input) },
    team: {
      task: (input: unknown) => host.task(input),
      readDocument: (input: unknown) => host.readDocument(input),
    },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

function connected(
  incompatibility: ServerConnection["incompatibility"] = null,
): Server {
  return {
    connections: [
      {
        orgId: NORTHWIND,
        organisation: { name: "Northwind" },
        server: { origin: SERVER, host: "verdikt.northwind.dev" },
        account: { email: "ada@northwind.dev", role: "member", name: null },
        link: "reachable",
        incompatibility,
        copiesConversations: true,
        deletesConversations: true,
        membersReadInsights: true,
      },
    ],
    shown: NORTHWIND,
  };
}

function alansTask(paths: string[]) {
  return {
    task: {
      taskId: ALANS,
      title: "Speed up the board",
      repoName: "platform",
      branch: null,
      createdAt: "2026-11-20T10:00:00.000Z",
      archivedAt: null,
    },
    member: { id: "alan", name: "Alan" },
    documents: paths.map((path) => ({
      id: path,
      path,
      size: 10,
      updatedAt: "2026-11-20T10:00:00.000Z",
      openComments: 0,
      title: null,
      excerpt: null,
    })),
    next: 1,
  };
}

function resolver(
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useResolveDocLink(), { wrapper }).result.current;
}

function target(link: DocLink | null, queryClient: QueryClient) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useDocLinkTarget(link), { wrapper }).result;
}

function quiet() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(
    orpc.preference.get.queryKey(),
    preferencesShowing(NORTHWIND),
  );
  return queryClient;
}

beforeEach(() => {
  for (const call of Object.values(host)) {
    call.mockReset();
  }
  host.get.mockResolvedValue(connected());
  host.list.mockResolvedValue({
    tasks: [{ id: MINE, title: "Fix the login" }],
    flowConversations: [],
    toolConversations: [],
  });
  host.checkPaths.mockImplementation(() =>
    Promise.resolve({ paths: [{ path: PLAN, kind: "markdown" }] }),
  );
  host.task.mockResolvedValue(alansTask([PLAN]));
});

it("finds a document of mine in its worktree", async () => {
  await expect(
    resolver()({ server: SERVER, taskId: MINE, path: PLAN }),
  ).resolves.toEqual({
    kind: "found",
    owner: null,
    taskTitle: "Fix the login",
  });
  expect(host.checkPaths).toHaveBeenCalledExactlyOnceWith({
    taskId: MINE,
    paths: [PLAN],
  });
  expect(host.task).not.toHaveBeenCalled();
});

it.each([
  ["absent", null],
  ["not a document", "text"],
])("finds no document of mine that is %s", async (_case, kind) => {
  host.checkPaths.mockResolvedValue({ paths: [{ path: PLAN, kind }] });

  await expect(
    resolver()({ server: SERVER, taskId: MINE, path: PLAN }),
  ).resolves.toEqual({ kind: "not-found" });
});

it("finds a member's document in the mirror, without reading it", async () => {
  await expect(
    resolver()({ server: SERVER, taskId: ALANS, path: PLAN }),
  ).resolves.toEqual({
    kind: "found",
    owner: { name: "Alan" },
    taskTitle: "Speed up the board",
  });
  expect(host.task).toHaveBeenCalledExactlyOnceWith({
    taskId: ALANS,
    space: { orgId: NORTHWIND_ID },
  });
  expect(host.checkPaths).not.toHaveBeenCalled();
  expect(host.readDocument).not.toHaveBeenCalled();
});

it("finds no member's document the mirror does not hold", async () => {
  host.task.mockResolvedValue(alansTask(["notes.md"]));

  await expect(
    resolver()({ server: SERVER, taskId: ALANS, path: PLAN }),
  ).resolves.toEqual({ kind: "not-found" });
});

it.each([
  ["a member's task the mirror no longer holds", ALANS],
  ["an unknown task", UNKNOWN],
])("finds nothing for %s", async (_case, taskId) => {
  host.task.mockResolvedValue(null);

  await expect(
    resolver()({ server: SERVER, taskId, path: PLAN }),
  ).resolves.toEqual({ kind: "not-found" });
  expect(host.task).toHaveBeenCalledExactlyOnceWith({
    taskId,
    space: { orgId: NORTHWIND_ID },
  });
  expect(host.checkPaths).not.toHaveBeenCalled();
});

it("finds a task of mine the cached task list does not hold yet", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(orpc.task.list.queryKey(), {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });

  await expect(
    resolver(queryClient)({ server: SERVER, taskId: MINE, path: PLAN }),
  ).resolves.toEqual({
    kind: "found",
    owner: null,
    taskTitle: "Fix the login",
  });
  expect(host.task).not.toHaveBeenCalled();
});

it("reads the task list once when it is not cached yet", async () => {
  host.task.mockResolvedValue(alansTask([PLAN]));

  await resolver()({ server: SERVER, taskId: ALANS, path: PLAN });

  expect(host.list).toHaveBeenCalledOnce();
});

it.each([
  {
    state: "in solo",
    server: { connections: [], shown: null },
    outcome: { kind: "solo" },
  },
  {
    state: "while paused",
    server: connected({
      outdated: "app",
      version: "0.3.0",
      neededVersion: "0.4.0",
    }),
    outcome: { kind: "paused" },
  },
])(
  "refuses $state without looking for the task",
  async ({ server, outcome }) => {
    host.get.mockResolvedValue(server);

    await expect(
      resolver()({ server: SERVER, taskId: MINE, path: PLAN }),
    ).resolves.toEqual(outcome);
    expect(host.list).not.toHaveBeenCalled();
    expect(host.task).not.toHaveBeenCalled();
  },
);

it("reads nothing while no link is pasted", async () => {
  const queryClient = quiet();
  const result = target(null, queryClient);

  await Promise.resolve();

  expect(result.current).toBeNull();
  expect(queryClient.isFetching()).toBe(0);
  expect(host.get).not.toHaveBeenCalled();
  expect(host.list).not.toHaveBeenCalled();
});

it("refuses at once from the cached connection, without looking for the task", () => {
  const queryClient = quiet();
  queryClient.setQueryData(orpc.server.get.queryKey(), {
    connections: [],
    shown: null,
  });

  const result = target(
    { server: SERVER, taskId: MINE, path: PLAN },
    queryClient,
  );

  expect(result.current).toEqual({ kind: "solo" });
  expect(host.list).not.toHaveBeenCalled();
});

it("gives no target for another server's link, so ⌘K searches it as text, and looks nothing up", async () => {
  const queryClient = quiet();
  queryClient.setQueryData(orpc.server.get.queryKey(), connected());

  const result = target(
    { server: "https://verdikt.acme-corp.io", taskId: MINE, path: PLAN },
    queryClient,
  );
  await Promise.resolve();

  expect(result.current).toBeNull();
  expect(queryClient.isFetching()).toBe(0);
  expect(host.list).not.toHaveBeenCalled();
  expect(host.task).not.toHaveBeenCalled();
});

it("is pending, then finds the document through the resolver", async () => {
  const result = target({ server: SERVER, taskId: ALANS, path: PLAN }, quiet());

  expect(result.current).toBe("pending");
  await waitFor(() => {
    expect(result.current).toEqual({
      kind: "found",
      owner: { name: "Alan" },
      taskTitle: "Speed up the board",
    });
  });
});

it("reads the connection once when it is not cached yet, then refuses from it", async () => {
  host.get.mockResolvedValue({ connections: [], shown: null });

  const result = target({ server: SERVER, taskId: MINE, path: PLAN }, quiet());

  expect(result.current).toBe("pending");
  await waitFor(() => {
    expect(result.current).toEqual({ kind: "solo" });
  });
  expect(host.get).toHaveBeenCalledOnce();
  expect(host.list).not.toHaveBeenCalled();
});

it("reads no connection the cache already holds", async () => {
  const queryClient = quiet();
  queryClient.setQueryData(orpc.server.get.queryKey(), connected());

  const result = target(
    { server: SERVER, taskId: ALANS, path: PLAN },
    queryClient,
  );

  await waitFor(() => {
    expect(result.current).toMatchObject({ kind: "found" });
  });
  expect(host.get).not.toHaveBeenCalled();
});

it("follows the connection while a link is shown", async () => {
  const queryClient = quiet();
  const key = orpc.server.get.queryKey();
  queryClient.setQueryData(key, connected());
  const result = target(
    { server: SERVER, taskId: ALANS, path: PLAN },
    queryClient,
  );
  await waitFor(() => {
    expect(result.current).toMatchObject({ kind: "found" });
  });

  act(() => {
    queryClient.setQueryData(
      key,
      connected({ outdated: "app", version: "0.3.0", neededVersion: "0.4.0" }),
    );
  });
  await waitFor(() => {
    expect(result.current).toEqual({ kind: "paused" });
  });

  act(() => {
    queryClient.setQueryData(key, { connections: [], shown: null });
  });
  await waitFor(() => {
    expect(result.current).toEqual({ kind: "solo" });
  });

  host.task.mockResolvedValue(alansTask(["notes.md"]));
  act(() => {
    queryClient.setQueryData(key, connected());
  });
  await waitFor(() => {
    expect(result.current).toEqual({ kind: "not-found" });
  });
  expect(host.task).toHaveBeenCalledTimes(2);
  expect(host.get).not.toHaveBeenCalled();
});

it.each([
  ["the connection", () => host.get.mockRejectedValue(new Error("down"))],
  ["the task", () => host.task.mockRejectedValue(new Error("down"))],
])(
  "says the link could not be read when %s cannot be read",
  async (_case, fail) => {
    fail();

    const result = target(
      { server: SERVER, taskId: ALANS, path: PLAN },
      quiet(),
    );

    await waitFor(() => {
      expect(result.current).toBe("unreadable");
    });
  },
);
