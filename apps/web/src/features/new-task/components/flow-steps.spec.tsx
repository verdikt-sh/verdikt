import type { FlowStep } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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

function show(view: FlowView): void {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  const queryClient = new QueryClient();
  queryClient.setQueryData(agentsQuery().queryKey, { agents: AGENTS });
  render(
    <QueryClientProvider client={queryClient}>
      <FlowSteps
        view={view}
        flow={{
          steps: [
            { ...STEP, id: "plan", skill: "plan" },
            { ...STEP, id: "tidy", skill: "tidy", agent: "claude" },
            { ...STEP, id: "review", skill: "review", agent: "codex" },
          ],
          defaults: {
            model: null,
            effort: null,
            permissions: null,
            trustTools: false,
          },
        }}
      />
    </QueryClientProvider>,
  );
}

it.each(["list", "graph"] as const)(
  "names the agent of the only step of the %s that another agent than Claude runs",
  (view) => {
    show(view);

    const named = screen.getAllByTitle(/Codex|Claude Code/u);
    expect(named).toHaveLength(1);
    expect(
      within(screen.getByRole("button", { name: /review/u })).getByTitle(
        "Codex",
      ),
    ).toHaveTextContent("Codex");
  },
);
