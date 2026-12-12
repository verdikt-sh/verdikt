import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NORTHWIND_ID, serverWith } from "~/__tests__/server-state";
import {
  type MoveToOrganisation,
  useMoveToOrganisation,
} from "~/hooks/use-move-to-organisation";
import { notify, notifyWithAction } from "~/lib/notify";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const NORTHWIND = { orgId: NORTHWIND_ID, name: "Northwind" };

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  move: vi.fn<(input: unknown) => Promise<unknown>>(),
  setPreference: vi.fn<(input: unknown) => Promise<unknown>>(),
  never: () => new Promise(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: { get: () => host.get() },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: null }),
      set: (input: unknown) => host.setPreference(input),
    },
    task: {
      list: host.never,
      moveToOrganisation: (input: unknown) => host.move(input),
    },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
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
  host.get.mockReset();
  host.get.mockResolvedValue(
    serverWith({ organisation: { name: "Northwind" } }, null),
  );
  host.move.mockReset();
  host.setPreference.mockReset();
  host.setPreference.mockResolvedValue(null);
  vi.mocked(notify).mockReset();
  vi.mocked(notifyWithAction).mockReset();
});

async function mount(): Promise<{ moves: () => MoveToOrganisation }> {
  let latest: MoveToOrganisation | null = null;
  function Probe() {
    latest = useMoveToOrganisation();
    return (
      <p>{latest.targetsOf({ orgId: null, pickedUp: null }).length} targets</p>
    );
  }
  const rootRoute = createRootRoute();
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/",
        component: Probe,
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId",
        component: () => <p>The task</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByText("1 targets");
  return {
    moves: () => {
      if (latest === null) {
        throw new Error("not mounted");
      }
      return latest;
    },
  };
}

it("offers every connected organisation for a Personal task, and none for a task already in one", async () => {
  const { moves } = await mount();

  expect(moves().targetsOf({ orgId: null, pickedUp: null })).toEqual([
    NORTHWIND,
  ]);
  expect(moves().targetsOf({ orgId: NORTHWIND_ID, pickedUp: null })).toEqual(
    [],
  );
});

it("says where the task went, and opens it there from the toast", async () => {
  host.move.mockResolvedValue({ taskId: TASK_ID });
  const { moves } = await mount();

  moves().move(TASK_ID, NORTHWIND);

  await waitFor(() => {
    expect(notifyWithAction).toHaveBeenCalledWith("TASK.MOVED", {
      values: { organisation: "Northwind" },
      onAction: expect.any(Function),
    });
  });
  expect(host.move).toHaveBeenCalledWith({
    taskId: TASK_ID,
    orgId: NORTHWIND_ID,
  });

  vi.mocked(notifyWithAction).mock.calls[0]?.[1].onAction();

  expect(await screen.findByText("The task")).toBeInTheDocument();
  expect(host.setPreference).toHaveBeenCalledWith({
    name: "currentOrganisation",
    value: NORTHWIND_ID,
  });
});

it("says why a move failed by its code", async () => {
  host.move.mockRejectedValue(new Error("the host failed"));
  const { moves } = await mount();

  moves().move(TASK_ID, NORTHWIND);

  await waitFor(() => {
    expect(notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(notifyWithAction).not.toHaveBeenCalled();
});
