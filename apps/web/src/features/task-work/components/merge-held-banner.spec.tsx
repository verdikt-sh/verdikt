import type { MergeAgent, RunMerge } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { MergeHeldBanner } from "~/features/task-work/components/merge-held-banner";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const RESOLVE_ID = "0190a4c0-0000-7000-9000-000000000005";

const host = vi.hoisted(() => ({
  leaveLaneOut:
    vi.fn<
      (input: {
        runId: string;
        seq: number;
        lane: string;
      }) => Promise<{ handled: boolean }>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ flow: { leaveLaneOut: host.leaveLaneOut } });
});

beforeEach(() => {
  host.leaveLaneOut.mockReset();
});

const HELD_AGENT: MergeAgent = {
  seq: 5,
  sessionId: RESOLVE_ID,
  review: false,
  paths: ["docs/api.md"],
  hunks: 1,
  runsOnce: false,
};

const HELD: RunMerge = {
  phase: "held",
  lanes: [
    { lane: "api", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
    {
      lane: "docs",
      outcome: "conflict",
      paths: ["docs/api.md"],
      hunks: 1,
      unmarked: [],
    },
  ],
  next: null,
  failure: "markers",
  resolve: { agent: null, model: "sonnet", effort: "medium", always: false },
  agent: HELD_AGENT,
};

function renderBanner(merge: RunMerge) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={new QueryClient()}>
          <MergeHeldBanner taskId={TASK_ID} runId="r" seq={4} merge={merge} />
          <ToasterMount />
        </QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/runs/r/steps/4`],
    }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

it("offers to resolve the conflict in the agent's session, a link that opens it", async () => {
  const view = renderBanner(HELD);

  expect(
    await screen.findByText(/The agent left conflict markers/u),
  ).toBeVisible();
  const resolve = screen.getByRole("link", { name: "Resolve in a session" });
  expect(resolve).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/sessions/${RESOLVE_ID}`,
  );
  fireEvent.click(resolve);

  await vi.waitFor(() => {
    expect(view.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${RESOLVE_ID}`,
    );
  });
});

it("sends to the files when the agent runs only once, since nobody can talk to it", async () => {
  renderBanner({
    ...HELD,
    agent: { ...HELD_AGENT, runsOnce: true },
  });

  expect(
    await screen.findByText(/Resolve them in the files, then go on/u),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "Open its session" })).toBeVisible();
  expect(screen.queryByText("Resolve in a session")).not.toBeInTheDocument();
});

it("leaves the conflicting part out of the merge", async () => {
  host.leaveLaneOut.mockResolvedValue({ handled: true });
  renderBanner({ ...HELD, failure: "agent" });

  expect(
    await screen.findByText(/The agent stopped on an error/u),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Leave docs out" }));

  await vi.waitFor(() => {
    expect(host.leaveLaneOut).toHaveBeenCalledWith({
      runId: "r",
      seq: 4,
      lane: "docs",
    });
  });
});

it("says when the part could not be left out", async () => {
  host.leaveLaneOut.mockResolvedValue({ handled: false });
  renderBanner(HELD);

  fireEvent.click(
    await screen.findByRole("button", { name: "Leave docs out" }),
  );

  expect(
    await screen.findByText("The part could not be left out."),
  ).toBeVisible();
});

it("shows nothing while the agent resolves", async () => {
  renderBanner({ ...HELD, phase: "resolving", failure: null });

  expect(
    await screen.findByRole("region", { name: /Notifications/u }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
