import type { Task, TaskList, Uncommitted } from "@repo/sdk";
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
import { beforeEach, expect, it, vi } from "vitest";

import { ArchiveConfirmContainer } from "~/features/archive/archive-confirm.container";
import {
  useArchiveRequest,
  useArchiveRequestActions,
} from "~/hooks/use-archive-request";
import { taskListQuery } from "~/lib/host-queries";

type TaskInput = { taskId: string };

const host = vi.hoisted(() => ({
  uncommitted: vi.fn<(input: TaskInput) => Promise<unknown>>(),
  taskRuns: vi.fn<(input: { taskIds: string[] }) => Promise<unknown>>(),
  documents: vi.fn<(input: TaskInput) => Promise<unknown>>(),
  archive: vi.fn<(input: TaskInput) => Promise<null>>(),
  archiveSettled: vi.fn<(input: TaskInput) => Promise<unknown>>(),
}));

vi.mock("~/lib/notify", () => ({
  notify: () => undefined,
  notifySaveRefused: () => undefined,
  notifyRetryable: () => undefined,
  notifyUndoable: () => () => undefined,
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    archive: {},
    automation: { archived: {}, archivedRuns: {} },
    team: { documentPath: () => Promise.resolve({ path: null }) },
    task: {
      list: () => new Promise(() => undefined),
      archived: () => new Promise(() => undefined),
      uncommitted: (input: TaskInput) => host.uncommitted(input),
      archive: (input: TaskInput) => host.archive(input),
      archiveSettled: (input: TaskInput) => host.archiveSettled(input),
      restore: () => new Promise(() => undefined),
      restoreSettled: () => new Promise(() => undefined),
      restoreWorktree: () => new Promise(() => undefined),
      worktreePresence: () => new Promise(() => undefined),
    },
    flow: {
      taskRuns: (input: { taskIds: string[] }) => host.taskRuns(input),
    },
    document: {
      list: (input: TaskInput) => host.documents(input),
      watchList: () => new Promise(() => undefined),
    },
    session: {
      archive: () => new Promise(() => undefined),
      restore: () => new Promise(() => undefined),
    },
    script: { get: () => new Promise(() => undefined) },
  };
  return {
    hostPlatform: "darwin",
    hostConnectionStatus: () => "connecting",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK: Task = {
  id: "0190a4c0-0000-7000-8000-000000000001",
  title: "Rate limiting on the public API",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "platform",
  branch: "verdikt/rate-limiting",
  worktree: {
    kind: "worktree",
    status: "ready",
    path: "/repo/.verdikt/t1",
    failure: null,
  },
  state: "on",
};

const LISTED: Uncommitted = {
  kind: "listed",
  files: [
    {
      path: "src/api/public/middleware/rate-limit.ts",
      status: "modified",
      added: 18,
      removed: 4,
    },
    { path: ".env.local", status: "untracked", added: null, removed: null },
  ],
  total: 2,
};

let request: Task | null = null;
let openRequest: (task: Task) => void = () => undefined;
let closeRequest: () => void = () => undefined;

function Screen() {
  request = useArchiveRequest();
  ({ open: openRequest, close: closeRequest } = useArchiveRequestActions());
  return <ArchiveConfirmContainer />;
}

async function mount() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const list: TaskList = {
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };
  queryClient.setQueryData(taskListQuery().queryKey, list);
  const router = createRouter({
    routeTree: createRootRoute({ component: Screen }),
    history: createMemoryHistory({ initialEntries: ["/archived"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await waitFor(() => {
    expect(router.state.status).toBe("idle");
  });
  act(() => {
    closeRequest();
  });
}

function ask(task: Task): void {
  act(() => {
    openRequest(task);
  });
}

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.documents.mockResolvedValue({
    documents: [
      { name: "a.md", path: "a.md" },
      { name: "b.md", path: "b.md" },
      { name: "variants/careful/b.md", path: "variants/careful/b.md" },
      { name: "c.md", path: "c.md" },
    ],
    variantDocuments: [],
  });
  host.taskRuns.mockResolvedValue({ runs: [] });
  host.archiveSettled.mockResolvedValue({ outcome: "done" });
});

it("shows nothing until an archive is asked for", async () => {
  await mount();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.uncommitted).not.toHaveBeenCalled();
});

it("opens at once from the cache, then counts the documents and the uncommitted files once the host answers", async () => {
  const answer = Promise.withResolvers<{
    uncommitted: Uncommitted;
    teardown: boolean;
  }>();
  host.uncommitted.mockReturnValue(answer.promise);
  await mount();

  ask(TASK);

  const dialog = await screen.findByRole("dialog", {
    name: "Archive task “Rate limiting on the public API”?",
  });
  expect(dialog).not.toHaveTextContent("uncommitted");
  await waitFor(() => {
    expect(dialog).toHaveTextContent("Keeps a copy of its 3 documents");
  });
  expect(host.uncommitted).toHaveBeenCalledWith({ taskId: TASK.id });

  answer.resolve({ uncommitted: LISTED, teardown: true });

  await waitFor(() => {
    expect(dialog).toHaveTextContent(
      "2 uncommitted files are kept, and come back if you restore the task.",
    );
  });
  expect(dialog).toHaveTextContent("Runs teardown, keeps a copy");
});

it("names the runs of the task that are not over, and not those that are", async () => {
  host.uncommitted.mockResolvedValue({
    uncommitted: { kind: "none" },
    teardown: false,
  });
  host.taskRuns.mockResolvedValue({
    runs: [
      { status: "success", flowName: "plan", steps: [] },
      { status: "waiting", flowName: "ship", steps: [] },
      { status: "running", flowName: "compare", steps: [] },
    ],
  });
  await mount();

  ask(TASK);

  await waitFor(() => {
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "The flows ship, compare are not finished: what they run is stopped. Restore the task to go on with them.",
    );
  });
  expect(screen.getByRole("dialog")).not.toHaveTextContent("plan");
  expect(host.taskRuns).toHaveBeenCalledWith({ taskIds: [TASK.id] });
});

it("says that a flow would be stopped until the runs of the task are read, and when they cannot be", async () => {
  const runs = Promise.withResolvers<unknown>();
  host.uncommitted.mockResolvedValue({
    uncommitted: { kind: "none" },
    teardown: false,
  });
  host.taskRuns.mockReturnValue(runs.promise);
  await mount();

  ask(TASK);

  const text =
    "What a flow still runs is stopped. Restore the task to go on with it.";
  expect(await screen.findByRole("dialog")).toHaveTextContent(text);
  runs.reject(new Error("the host is gone"));
  await act(() => Promise.resolve());
  expect(screen.getByRole("dialog")).toHaveTextContent(text);
});

it("archives the task and closes on Archive", async () => {
  host.uncommitted.mockResolvedValue({ uncommitted: LISTED, teardown: true });
  host.archive.mockResolvedValue(null);
  await mount();
  ask(TASK);

  fireEvent.click(await screen.findByRole("button", { name: /^Archive/ }));

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(request).toBeNull();
  await waitFor(() => {
    expect(host.archive).toHaveBeenCalledWith({ taskId: TASK.id });
  });
});

it("forgets the request and archives nothing on Cancel", async () => {
  host.uncommitted.mockResolvedValue({ uncommitted: LISTED, teardown: true });
  await mount();
  ask(TASK);

  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(request).toBeNull();
  expect(host.archive).not.toHaveBeenCalled();
});

it("says the uncommitted files are kept, without a number, when the host fails to list them", async () => {
  host.uncommitted.mockRejectedValue(new Error("git status failed"));
  await mount();
  ask(TASK);

  const dialog = await screen.findByRole("dialog");
  await waitFor(() => {
    expect(dialog).toHaveTextContent(
      "Uncommitted files are kept, and come back if you restore the task.",
    );
  });
  expect(dialog).not.toHaveTextContent("teardown");
});

it("asks the host nothing and counts no files when the task has no ready worktree", async () => {
  await mount();
  host.uncommitted.mockClear();
  host.documents.mockClear();
  ask({
    ...TASK,
    id: "0190a4c0-0000-7000-8000-000000000002",
    worktree: {
      kind: "worktree",
      status: "failed",
      path: null,
      failure: "unknown",
    },
  });

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Keeps a copy of its documents");
  expect(dialog).not.toHaveTextContent("uncommitted");
  expect(host.uncommitted).not.toHaveBeenCalled();
  expect(host.documents).not.toHaveBeenCalled();
});

it("archives once when the archive is asked again while the first is still running", async () => {
  const held = Promise.withResolvers<null>();
  host.uncommitted.mockResolvedValue({ uncommitted: LISTED, teardown: true });
  host.archive.mockReturnValue(held.promise);
  await mount();

  ask(TASK);
  fireEvent.click(await screen.findByRole("button", { name: /^Archive/ }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  ask(TASK);
  fireEvent.click(await screen.findByRole("button", { name: /^Archive/ }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  expect(host.archive).toHaveBeenCalledTimes(1);
  held.resolve(null);
  await waitFor(() => {
    expect(host.archiveSettled).toHaveBeenCalledTimes(1);
  });
  expect(host.archive).toHaveBeenCalledTimes(1);
});
