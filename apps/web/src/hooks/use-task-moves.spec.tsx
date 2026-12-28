import type { Server } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NORTHWIND_ID, serverWith } from "~/__tests__/server-state";
import { useMoveRequest } from "~/hooks/use-move-request";
import { type TaskMoves, useTaskMoves } from "~/hooks/use-task-moves";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const NORTHWIND = { orgId: NORTHWIND_ID, name: "Northwind" };

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<Server>>(),
  move: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    server: { get: host.get },
    task: { moveToOrganisation: host.move },
  }),
);

beforeEach(() => {
  host.get.mockReset();
  host.get.mockResolvedValue(
    serverWith(
      {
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
      },
      null,
    ),
  );
  host.move.mockReset();
});

async function mount(): Promise<{ moves: () => TaskMoves }> {
  let latest: TaskMoves | null = null;
  function Probe() {
    latest = useTaskMoves();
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

it("offers every connected organisation for a Personal task, and Personal alone for a task already in one", async () => {
  const { moves } = await mount();

  expect(moves().targetsOf({ orgId: null, pickedUp: null })).toEqual([
    NORTHWIND,
  ]);
  expect(moves().targetsOf({ orgId: NORTHWIND_ID, pickedUp: null })).toEqual([
    { orgId: null, name: "Personal", from: NORTHWIND },
  ]);
});

it("offers no move for a task picked up, nor for one whose organisation is no longer connected", async () => {
  const { moves } = await mount();

  expect(
    moves().targetsOf({
      orgId: NORTHWIND_ID,
      pickedUp: { memberName: "Sam", memberTaskState: "on" },
    }),
  ).toEqual([]);
  expect(
    moves().targetsOf({
      orgId: "0193f5a0-7c1e-7a00-8000-000000000002",
      pickedUp: null,
    }),
  ).toEqual([]);
});

it("asks before it moves, and leaves the task where it is", async () => {
  const { moves } = await mount();
  const { result } = renderHook(() => useMoveRequest());

  act(() => {
    moves().ask({ taskId: TASK_ID, target: NORTHWIND, opener: null });
  });

  expect(result.current).toEqual({
    taskId: TASK_ID,
    target: NORTHWIND,
    opener: null,
  });
  expect(host.move).not.toHaveBeenCalled();
});
