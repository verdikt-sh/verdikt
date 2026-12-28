import type { FlowStep } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { FlowSteps } from "~/features/new-task/components/flow-steps";
import { agentsQuery } from "~/lib/agent-queries";
import type { FlowView } from "~/lib/flow-view-storage";

const STEP: FlowStep = {
  id: "plan",
  kind: "skill",
  next: [],
  skill: "plan",
  args: null,
  description: null,
  transition: "waits",
  model: null,
  effort: null,
  problem: null,
  place: null,
  takesLaunchText: false,
  agent: null,
  with: null,
  arguments: null,
  tools: [],
  confirm: false,
};

class NoResizeObserver {
  public observe(): void {}
  public unobserve(): void {}
  public disconnect(): void {}
}

async function show(view: FlowView): Promise<void> {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  const queryClient = new QueryClient();
  queryClient.setQueryData(agentsQuery().queryKey, { agents: AGENTS });
  const component = () => (
    <FlowSteps
      view={view}
      flow={{
        id: "ship",
        steps: [
          { ...STEP, id: "plan", skill: "plan" },
          { ...STEP, id: "tidy", skill: "tidy", agent: "claude" },
          { ...STEP, id: "review", skill: "review", agent: "codex" },
        ],
        modelsAsked: [],
        defaults: {
          model: null,
          effort: null,
          permissions: null,
          trustTools: false,
        },
      }}
    />
  );
  const rootRoute = createRootRoute();
  const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: Outlet,
  });
  const newTask = createRoute({
    getParentRoute: () => appRoute,
    path: "/new-task",
    component,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([appRoute.addChildren([newTask])]),
    history: createMemoryHistory({ initialEntries: ["/new-task"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: /review/u });
}

it.each(["list", "graph"] as const)(
  "names the agent of the only step of the %s that another agent than Claude runs",
  async (view) => {
    await show(view);

    const named = screen.getAllByTitle(/Codex|Claude Code/u);
    expect(named).toHaveLength(1);
    expect(
      within(screen.getByRole("button", { name: /review/u })).getByTitle(
        "Codex",
      ),
    ).toHaveTextContent("Codex");
  },
);
