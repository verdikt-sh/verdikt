import type {
  ForegroundCommands,
  RunAgainCode,
  RunAgainFrom,
  RunAgainView,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { SAME_LABELS } from "~/__tests__/run-again";
import { RunAgainDialog } from "~/components/app-shell/run-again-dialog";

const host = vi.hoisted(() => ({
  runAgainView:
    vi.fn<
      (input: {
        runId: string;
        from?: RunAgainFrom | null | undefined;
      }) => Promise<RunAgainView>
    >(),
  foregroundCommands: vi.fn<() => Promise<ForegroundCommands>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: { runAgainView: host.runAgainView },
    terminal: { foregroundCommands: host.foregroundCommands },
  });
});

const KEPT = { stepId: "check", kept: true, reason: "unchanged" } as const;
const ADDED = { stepId: "tag", kept: false, reason: "new" } as const;

function viewOf(over: Partial<RunAgainView> = {}): RunAgainView {
  return {
    runId: "run-1",
    taskId: "t1",
    flowId: "project:/code:ship",
    flowName: "ship",
    number: 2,
    from: "worktree",
    level: "project",
    source: { kind: "worktree" },
    commitBefore: "a1b2c3d",
    commitAfter: null,
    refused: null,
    rows: [KEPT, ADDED],
    flowGone: false,
    unchanged: false,
    changed: true,
    ...SAME_LABELS,
    inWorktree: true,
    code: null,
    ab: null,
    ...over,
  };
}

beforeEach(() => {
  host.runAgainView.mockReset();
  host.runAgainView.mockResolvedValue(viewOf());
  host.foregroundCommands.mockReset();
  host.foregroundCommands.mockResolvedValue({ commands: [] });
});

async function openDialog(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const onStart = vi.fn<() => void>();
  const root = createRootRoute({
    component: () => (
      <RunAgainDialog
        runId="run-1"
        earlier={1}
        starting={false}
        onStart={onStart}
        onClose={() => {}}
      />
    ),
  });
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <RouterProvider
        router={createRouter({
          routeTree: root,
          history: createMemoryHistory(),
        })}
      />
    </QueryClientProvider>,
  );
  await screen.findByRole("dialog");
  return { onStart, unmount };
}

it("reads the new version in the task's worktree, without a commit nor a choice, and starts it", async () => {
  const { onStart } = await openDialog();

  expect(await screen.findByText(/^New version read/u)).toHaveTextContent(
    /^New version read from the worktree of this task$/u,
  );
  expect(host.runAgainView).toHaveBeenCalledExactlyOnceWith({
    runId: "run-1",
    from: "worktree",
  });
  expect(screen.queryByText("Run from")).not.toBeInTheDocument();
  expect(screen.getByRole("dialog")).not.toHaveTextContent("frozen for it");
  expect(screen.getAllByRole("listitem").at(-1)).toHaveTextContent(
    "tagruns againnew in this flow",
  );
  fireEvent.click(screen.getByRole("button", { name: "Start run 2" }));

  expect(onStart).toHaveBeenCalledOnce();
});

it.each<{ over: Partial<RunAgainView>; shown: string }>([
  {
    over: { source: { kind: "working-tree" }, inWorktree: false },
    shown: "your local copy",
  },
  {
    over: { level: "personal", source: null, inWorktree: false },
    shown: "your personal flow",
  },
  {
    over: { level: "personal", source: null },
    shown: "your personal flow and the worktree of this task",
  },
])("says the new version comes from $shown", async ({ over, shown }) => {
  host.runAgainView.mockResolvedValue(viewOf(over));
  await openDialog();

  expect(await screen.findByText(/^New version read/u)).toHaveTextContent(
    new RegExp(`^New version read from ${shown}$`, "u"),
  );
});

const CODE: RunAgainCode = {
  current: "demo/ship",
  branch: "demo/ship-run-2",
  start: "before",
  checkpoints: ["check"],
  blocked: null,
};

it.each<{
  over: Partial<RunAgainCode>;
  rows: RunAgainView["rows"];
  told: string;
}>([
  {
    over: {},
    rows: [KEPT, ADDED],
    told: "Starts on a new branch, demo/ship-run-2, from the files as they were after check. The commits stay on demo/ship. Verdikt itself keeps the files not committed, your own changes included. The modified flow comes along, not committed. Files git ignores stay as they are now.",
  },
  {
    over: {},
    rows: [ADDED],
    told: "Starts on a new branch, demo/ship-run-2, from the files as they were before run 1.",
  },
  {
    over: { start: "left" },
    rows: [KEPT, ADDED],
    told: "Starts on a new branch, demo/ship-run-2, from the files as run 1 left them.",
  },
  {
    over: { start: "now" },
    rows: [KEPT, ADDED],
    told: "from the files as they are now. Verdikt kept no copy of the files from before this step.",
  },
  {
    over: { start: "stays" },
    rows: [KEPT, ADDED],
    told: "Goes on in the same worktree, on demo/ship, with the files as they are now.",
  },
])(
  "says on which branch and from which files it starts: $over",
  async ({ over, rows, told }) => {
    host.runAgainView.mockResolvedValue(
      viewOf({ rows, code: { ...CODE, ...over } }),
    );
    await openDialog();

    await screen.findAllByRole("listitem");
    expect(screen.getByRole("dialog")).toHaveTextContent(told);
    expect(screen.getByRole("button", { name: "Start run 2" })).toBeEnabled();
  },
);

it("says a step the user skipped stays skipped", async () => {
  host.runAgainView.mockResolvedValue(
    viewOf({ rows: [{ ...KEPT, reason: "skipped" }, ADDED] }),
  );
  await openDialog();

  expect((await screen.findAllByRole("listitem"))[0]).toHaveTextContent(
    "checkkeptskipped in run 1, stays skipped",
  );
});

it("warns that a command still runs in a terminal when the files go back, and still starts", async () => {
  host.foregroundCommands.mockResolvedValue({ commands: ["pnpm dev"] });
  host.runAgainView.mockResolvedValue(viewOf({ code: CODE }));
  const { onStart } = await openDialog();

  expect(await screen.findByRole("status")).toHaveTextContent(
    "pnpm dev is still running in the terminal: its files change under it.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Start run 2" }));
  expect(onStart).toHaveBeenCalledOnce();
});

it.each(["now", "stays"] as const)(
  "says nothing of a command when the files stay as they are: %s",
  async (start) => {
    host.foregroundCommands.mockResolvedValue({ commands: ["pnpm dev"] });
    host.runAgainView.mockResolvedValue(viewOf({ code: { ...CODE, start } }));
    await openDialog();

    await screen.findAllByRole("listitem");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(host.foregroundCommands).not.toHaveBeenCalled();
  },
);

it("says why it cannot start while git is in the middle of a merge, and starts nothing", async () => {
  const blocked =
    "A merge is under way in this worktree. Finish it or abort it, then start.";
  host.runAgainView.mockResolvedValue(viewOf({ code: { ...CODE, blocked } }));
  const { onStart } = await openDialog();

  expect(await screen.findByText(blocked)).toBeInTheDocument();
  expect(screen.getByRole("dialog")).not.toHaveTextContent("demo/ship-run-2");
  const start = screen.getByRole("button", { name: "Start run 2" });
  expect(start).toBeDisabled();
  fireEvent.click(start);
  expect(onStart).not.toHaveBeenCalled();
});

it("starts nothing once the change is put back while the window opens", async () => {
  host.runAgainView.mockResolvedValue(
    viewOf({ rows: [KEPT], changed: false, unchanged: true }),
  );
  await openDialog();

  expect(
    await screen.findByText("The flow has not changed since this run"),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Start run 2" })).toBeDisabled();
});

it("never opens on what it compared the last time", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { unmount } = await openDialog(client);
  await screen.findByText("tag");
  const read = client.getQueryCache().getAll().length;
  unmount();
  await vi.waitFor(() => {
    expect(client.getQueryCache().getAll()).toHaveLength(read - 1);
  });
  const next = Promise.withResolvers<RunAgainView>();
  host.runAgainView.mockReturnValue(next.promise);

  await openDialog(client);

  expect(screen.queryByText("tag")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Start run/u })).toBeDisabled();
  next.resolve(viewOf({ rows: [KEPT], unchanged: true }));
  expect(await screen.findByText("check")).toBeInTheDocument();
});
