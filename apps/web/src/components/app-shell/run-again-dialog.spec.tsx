import type {
  FlowDetail,
  FlowSource,
  LaunchFrom,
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

import { RunAgainDialog } from "~/components/app-shell/run-again-dialog";

const host = vi.hoisted(() => ({
  get: vi.fn<(input: { id: string }) => Promise<FlowDetail>>(),
  runAgainView:
    vi.fn<
      (input: {
        runId: string;
        from?: LaunchFrom | null | undefined;
      }) => Promise<RunAgainView>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: { get: host.get, runAgainView: host.runAgainView },
  });
});

const BASE = {
  kind: "base",
  ref: "origin/main",
  commit: "a1b2c3d4e5",
} as const;

const SHIP: FlowDetail = {
  id: "project:/code:ship",
  token: "/ship",
  name: "ship",
  description: "",
  level: "project",
  repoPath: "/code",
  stepCount: 2,
  launchAsk: "nothing",
  onCheckout: false,
  launchable: true,
  problem: null,
  local: { files: 1, only: false, outdated: false, branch: "feat/ship" },
  deletedLocally: false,
  deletable: false,
  notReadyIn: [],
  source: BASE,
  label: "platform",
  path: ".verdikt/flows/ship.yaml",
  defaults: { model: null, effort: null, permissions: null },
  problemDetail: null,
  localChanges: null,
  inputs: [],
  steps: [],
};

const KEPT = { stepId: "check", kept: true, reason: "unchanged" } as const;
const ADDED = { stepId: "tag", kept: false, reason: "new" } as const;

function viewFrom(
  from: LaunchFrom,
  over: Partial<RunAgainView> = {},
): RunAgainView {
  return {
    runId: "run-1",
    taskId: "t1",
    flowId: SHIP.id,
    flowName: "ship",
    number: 2,
    from,
    level: "project",
    source: from === "base" ? BASE : { kind: "working-tree" },
    commitBefore: null,
    commitAfter: null,
    refused: null,
    rows: from === "base" ? [KEPT] : [KEPT, ADDED],
    flowGone: false,
    unchanged: from === "base",
    ab: null,
    ...over,
  };
}

beforeEach(() => {
  host.get.mockReset();
  host.get.mockResolvedValue(SHIP);
  host.runAgainView.mockReset();
  host.runAgainView.mockImplementation(({ from }) =>
    Promise.resolve(viewFrom(from ?? "local")),
  );
});

async function openDialog(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const onStart = vi.fn<(from: LaunchFrom) => void>();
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

it("compares with the version the earlier run came from, and starts it", async () => {
  const { onStart } = await openDialog();

  expect(await screen.findByText(/^Compared with/u)).toHaveTextContent(
    "Compared with your local copy",
  );
  expect(screen.getAllByRole("listitem").at(-1)).toHaveTextContent(
    "tagruns againnew in this flow",
  );
  fireEvent.click(screen.getByRole("button", { name: "Start run 2" }));

  expect(onStart).toHaveBeenCalledExactlyOnceWith("local");
});

it("lets choose the other version when the local copy differs from the base", async () => {
  await openDialog();

  fireEvent.click(
    await screen.findByRole("button", { name: "origin/main · a1b2c3d" }),
  );

  expect(
    await screen.findByText("Nothing changed since run 1."),
  ).toBeInTheDocument();
  expect(screen.getByText(/^Compared with/u)).toHaveTextContent(
    "Compared with origin/main · a1b2c3d",
  );
});

it("offers no choice while both versions are the same", async () => {
  host.get.mockResolvedValue({ ...SHIP, local: null });
  await openDialog();

  await screen.findByText(/^Compared with/u);

  expect(screen.queryByText("Run from")).not.toBeInTheDocument();
});

it.each<{
  level: RunAgainView["level"];
  source: FlowSource | null;
  shown: string;
}>([
  { level: "personal", source: null, shown: "your personal flow" },
  {
    level: "organisation",
    source: null,
    shown: "the flow it started with",
  },
])("names a $level flow", async ({ level, source, shown }) => {
  host.runAgainView.mockResolvedValue(viewFrom("local", { level, source }));
  await openDialog();

  expect(await screen.findByText(/^Compared with/u)).toHaveTextContent(
    `Compared with ${shown}`,
  );
});

it("says that what changed is not reached rather than that nothing changed", async () => {
  host.runAgainView.mockResolvedValue(viewFrom("local", { unchanged: true }));
  await openDialog();

  expect(
    await screen.findByText(
      "Run 1 ended before the steps that changed: nothing runs again.",
    ),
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
  next.resolve(viewFrom("local", { rows: [KEPT], unchanged: true }));
  expect(await screen.findByText("check")).toBeInTheDocument();
});
