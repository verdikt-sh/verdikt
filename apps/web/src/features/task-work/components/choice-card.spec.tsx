import type { ChoiceSuspension, FlowRun, TaskRun } from "@repo/sdk";
import type { VariantChanges, VariantDirInput } from "@repo/sdk/variant";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { ChoiceCard } from "~/features/task-work/components/choice-card";

const host = vi.hoisted(() => ({
  changes: vi.fn<(input: VariantDirInput) => Promise<VariantChanges | null>>(),
  taskRuns:
    vi.fn<(input: { taskIds: string[] }) => Promise<{ runs: TaskRun[] }>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    variant: { changes: host.changes },
    flow: { taskRuns: host.taskRuns },
  });
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const STEP = ".verdikt/runs/ship-1/try";

type Variant = ChoiceSuspension["variants"][number];
type RunVariant = NonNullable<TaskRun["steps"][number]["variants"]>[number];

const RUN: FlowRun = {
  runId: "run-1",
  status: "suspended",
  flowName: "plan-ab",
  parent: null,
  source: null,
  steps: [
    {
      kind: "skill",
      id: "plan",
      skill: "plan",
      version: null,
      args: null,
      prompt: "/plan",
      transition: "goes-on",
      status: "success",
      round: 0,
    },
    {
      kind: "choose",
      id: "pick",
      question: "Which plan goes on?",
      transition: "goes-on",
      status: "suspended",
      round: 0,
    },
  ],
  seq: 4,
  stepIndex: 1,
  round: 0,
  missing: [],
  continues: false,
  skipTo: [],
  reruns: [],
  stop: null,
  conflict: null,
  suspension: null,
  answer: null,
  paused: false,
  done: false,
  upcoming: null,
  next: null,
};

function variant(over: Partial<Variant> & { label: string }): Variant {
  return {
    kind: "skill",
    agent: "claude",
    durationMs: 180_000,
    rank: null,
    score: null,
    why: [],
    dir: `${STEP}/${over.label}`,
    ruledOut: null,
    flow: null,
    stepCount: null,
    ...over,
  };
}

function runVariant(
  over: Partial<RunVariant> & { label: string; rank: number },
): RunVariant {
  return {
    status: "success",
    kept: null,
    skill: "plan",
    model: null,
    dir: `${STEP}/${over.label}`,
    documents: `variants/${over.label}`,
    seq: 1,
    budget: null,
    budgetReached: false,
    failure: null,
    worktree: null,
    ...over,
  };
}

function choiceOf(variants: Variant[]): ChoiceSuspension {
  return {
    kind: "choice",
    question: "Which plan goes on?",
    variants,
    suggested: null,
    reasons: [],
    variantStep: true,
    notify: null,
  };
}

function taskRunOf(variants: RunVariant[]): TaskRun {
  return {
    agent: "claude",
    taskId: TASK_ID,
    runId: "run-1",
    flowName: "plan-ab",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "suspended",
    stop: null,
    paused: false,
    stepIndex: 1,
    stepCount: 2,
    outputs: [],
    steps: [
      {
        seq: 1,
        stepId: "try",
        workflow: null,
        round: 0,
        looped: false,
        earlierSessionIds: [],
        status: "success",
        target: { kind: "step", runId: "run-1", seq: 1 },
        item: null,
        sub: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        agent: "claude",
        kept: false,
        keepFailure: null,
        variants,
      },
    ],
  };
}

function changesOf(over: Partial<VariantChanges>): VariantChanges {
  return {
    added: 0,
    removed: 0,
    files: [],
    artifacts: [],
    ...over,
  };
}

function show(choice: ChoiceSuspension) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <TooltipProvider>
          <ChoiceCard taskId={TASK_ID} run={RUN} choice={choice} />
        </TooltipProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return screen.findByRole("group", { name: "Choose a variant" });
}

beforeEach(() => {
  host.taskRuns.mockResolvedValue({ runs: [] });
  host.changes.mockImplementation(({ dir }) =>
    Promise.resolve(
      dir === `${STEP}/terse/`
        ? changesOf({
            added: 31,
            removed: 4,
            files: [
              { path: "plan.md", change: "A", added: 11, removed: 0 },
              { path: "src/config.ts", change: "M", added: 20, removed: 4 },
            ],
          })
        : changesOf({}),
    ),
  );
});

afterEach(() => {
  host.changes.mockReset();
  host.taskRuns.mockReset();
});

it("counts, for each variant, the lines and files it changed since the start, with its rank and a summary of its files", async () => {
  const card = await show(
    choiceOf([
      variant({ label: "terse", rank: 1 }),
      variant({ label: "full", rank: 2, why: ["Covers the docs too."] }),
    ]),
  );

  await vi.waitFor(() => {
    expect(card).toHaveTextContent(
      "#1 terseSession · Claude · 3mChanges+31 −4 · 2 filesplan.md, src/config.ts",
    );
  });
  await vi.waitFor(() => {
    expect(card).toHaveTextContent(
      "#2 fullSession · Claude · 3mChanges+0 −0 · 0 filesCovers the docs too.",
    );
  });
  expect(host.changes).toHaveBeenCalledWith({
    taskId: TASK_ID,
    dir: `${STEP}/terse/`,
  });
});

it("says a variant stopped by its budget reached it, with no elapsed time", async () => {
  host.taskRuns.mockResolvedValue({
    runs: [
      taskRunOf([
        runVariant({ label: "terse", rank: 1, budgetReached: true }),
        runVariant({ label: "full", rank: 2 }),
      ]),
    ],
  });
  const card = await show(
    choiceOf([
      variant({
        label: "terse",
        kind: "script",
        agent: null,
        durationMs: 120_000,
      }),
      variant({
        label: "full",
        kind: "script",
        agent: null,
        durationMs: 42_000,
      }),
    ]),
  );

  await vi.waitFor(() => {
    expect(card).toHaveTextContent("terseScript · budget reached");
  });
  expect(card).not.toHaveTextContent("2m");
  expect(card).toHaveTextContent("fullScript · 42s");
});

it("shows a variant that failed as set aside, and lets no one pick it", async () => {
  const card = await show(
    choiceOf([
      variant({ label: "terse", rank: 1 }),
      variant({ label: "broken", rank: 2, score: 0, ruledOut: "failed" }),
      variant({ label: "late", rank: 3, ruledOut: "skipped" }),
    ]),
  );

  expect(card).toHaveTextContent("failed, set aside");
  expect(card).toHaveTextContent("skipped, set aside");
  expect(screen.getByRole("radio", { name: "terse" })).toBeEnabled();
  expect(screen.getByRole("radio", { name: "broken" })).toBeDisabled();
  expect(screen.getByRole("radio", { name: "late" })).toBeDisabled();
});
