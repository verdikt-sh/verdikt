import type { ChoiceSuspension, FlowRun, TaskRun } from "@repo/sdk";
import type {
  VariantArtifact,
  VariantChanges,
  VariantStepInput,
  VariantStepRead,
} from "@repo/sdk/variant";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { ChoiceCard } from "~/features/task-work/components/choice-card";

const host = vi.hoisted(() => ({
  step: vi.fn<(input: VariantStepInput) => Promise<VariantStepRead>>(),
  taskRuns:
    vi.fn<(input: { taskIds: string[] }) => Promise<{ runs: TaskRun[] }>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    variant: { step: host.step },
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
      variants: "try",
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

function changesOf(
  over: Partial<VariantChanges> & { slug: string },
): VariantChanges {
  return { added: 0, removed: 0, files: [], artifacts: [], ...over };
}

function artifact(
  path: string,
  name = path.slice(path.lastIndexOf("/") + 1),
): VariantArtifact {
  return {
    name,
    path,
    bytes: 12,
    at: "2026-12-20T08:00:00.000Z",
  };
}

function stepOf(
  variants: VariantChanges[],
  documents: VariantArtifact[] = [],
): VariantStepRead {
  return { fromStart: true, variants, documents };
}

const TERSE = changesOf({
  slug: "terse",
  added: 31,
  removed: 4,
  files: [
    { path: "plan.md", change: "A", added: 11, removed: 0 },
    { path: "src/config.ts", change: "M", added: 20, removed: 4 },
  ],
  artifacts: [artifact(`${STEP}/terse/summary.md`)],
});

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
  return { router, user: userEvent.setup() };
}

function boxOf(label: string): HTMLElement {
  return screen.getByRole("group", { name: `Variant ${label}` });
}

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

beforeEach(() => {
  host.taskRuns.mockResolvedValue({ runs: [] });
  host.step.mockResolvedValue(stepOf([TERSE]));
});

afterEach(() => {
  host.step.mockReset();
  host.taskRuns.mockReset();
});

it("shows, for each variant, who played it and for how long, then what it changed and wrote", async () => {
  show(
    choiceOf([
      variant({ label: "terse" }),
      variant({ label: "full", rank: 2 }),
    ]),
  );

  await screen.findByRole("button", {
    name: "Changes of terse, 2 files +31 −4",
  });
  expect(boxOf("terse")).toHaveTextContent(
    /^terseClaude · 3m2 files \+31 −4summary\.md$/,
  );
  expect(boxOf("full")).toHaveTextContent(
    /^#2 fullClaude · 3mChanged nothing$/,
  );
  expect(within(boxOf("full")).queryByRole("button")).not.toBeInTheDocument();
});

it("reads what every variant changed in one call", async () => {
  show(choiceOf([variant({ label: "terse" }), variant({ label: "full" })]));

  await screen.findByText("Changed nothing");
  expect(host.step).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    step: STEP,
  });
});

it("names a script variant by its kind, and a sub-flow variant by its flow", async () => {
  show(
    choiceOf([
      variant({
        label: "terse",
        kind: "script",
        agent: null,
        durationMs: 5000,
      }),
      variant({ label: "deep", agent: null, flow: "ship", stepCount: 2 }),
    ]),
  );

  await screen.findByText("Script · 5s");
  expect(boxOf("deep")).toHaveTextContent("flow /ship · 2 steps · 3m");
});

it("opens the changes or a document of a variant without picking it", async () => {
  const { router, user } = show(
    choiceOf([variant({ label: "terse" }), variant({ label: "full" })]),
  );

  await user.click(
    await screen.findByRole("button", { name: "summary.md of terse" }),
  );
  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      doc: `${STEP}/terse/summary.md`,
    });
  });
  await user.click(screen.getByRole("button", { name: /^Changes of terse/ }));
  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      doc: `${STEP}/terse/`,
    });
  });

  expect(screen.getByRole("radio", { name: "terse" })).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Keep" })).toBeDisabled();
});

it("picks a variant with the keyboard, and offers to keep it", async () => {
  const { user } = show(
    choiceOf([variant({ label: "terse" }), variant({ label: "full" })]),
  );
  (await screen.findByRole("radio", { name: "terse" })).focus();

  await user.keyboard(" ");
  expect(screen.getByRole("radio", { name: "terse" })).toBeChecked();
  expect(screen.getByRole("button", { name: "Keep terse" })).toBeEnabled();
});

it("shows three documents of a variant, and the others behind a button", async () => {
  host.step.mockResolvedValue(
    stepOf([
      changesOf({
        slug: "terse",
        artifacts: ["a.md", "b.md", "c.html", "d.md", "notes/e.md"].map(
          (name) => artifact(`${STEP}/terse/${name}`),
        ),
      }),
    ]),
  );
  const { router, user } = show(choiceOf([variant({ label: "terse" })]));

  await screen.findByRole("button", { name: "c.html of terse" });
  expect(
    screen.queryByRole("button", { name: "d.md of terse" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /^Changes of terse/ }),
  ).not.toBeInTheDocument();
  await user.click(
    screen.getByRole("button", { name: "2 more documents of terse" }),
  );
  await user.click(await screen.findByRole("menuitem", { name: "e.md" }));

  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      doc: `${STEP}/terse/notes/e.md`,
    });
  });
  expect(screen.getByRole("radio", { name: "terse" })).not.toBeChecked();
});

it("tells two documents of the same name apart by their folder", async () => {
  host.step.mockResolvedValue(
    stepOf([
      changesOf({
        slug: "terse",
        artifacts: [
          artifact(`${STEP}/terse/plan.md`),
          artifact(`${STEP}/terse/documents/plan.md`),
        ],
      }),
    ]),
  );
  show(choiceOf([variant({ label: "terse" })]));

  expect(
    await screen.findByRole("button", { name: "plan.md of terse" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "documents/plan.md of terse" }),
  ).toBeInTheDocument();
});

it("opens each document the judge wrote, from under the note", async () => {
  host.step.mockResolvedValue(
    stepOf(
      [TERSE],
      [
        artifact(".verdikt/tasks/fix/report.html"),
        artifact(
          ".verdikt/tasks/fix/reports/report.html",
          "reports/report.html",
        ),
      ],
    ),
  );
  const { router, user } = show(choiceOf([variant({ label: "terse" })]));

  const documents = await screen.findByRole("group", {
    name: "Documents written since",
  });
  expect(
    within(documents).getByRole("button", { name: "report.html" }),
  ).toBeInTheDocument();
  await user.click(
    within(documents).getByRole("button", { name: "reports/report.html" }),
  );

  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      doc: ".verdikt/tasks/fix/reports/report.html",
    });
  });
});

it("shows the rank, the score and the reasons a judge gave", async () => {
  show({
    ...choiceOf([
      variant({ label: "terse", rank: 1, score: 0.8, why: ["Clear."] }),
      variant({ label: "full", rank: 2, score: 0.4 }),
    ]),
    suggested: "terse",
  });

  await screen.findByRole("button", { name: /^Changes of terse/ });
  expect(boxOf("terse")).toHaveTextContent(
    /^#1 tersesuggestedClaude · 3m0\.80Clear\.2 files/,
  );
  expect(
    screen.getByRole("progressbar", { name: "Score of terse" }),
  ).toHaveValue(80);
  expect(screen.getByRole("radio", { name: "terse" })).toBeChecked();
});

it("does not say a variant changed nothing before it knows", async () => {
  host.step.mockReturnValue(new Promise(() => undefined));
  show(choiceOf([variant({ label: "terse" })]));

  await screen.findByRole("radio", { name: "terse" });
  expect(screen.queryByText("Changed nothing")).not.toBeInTheDocument();
});

it("does not say a variant changed nothing when its start was not kept", async () => {
  host.step.mockResolvedValue({
    fromStart: false,
    variants: [],
    documents: [],
  });
  show(choiceOf([variant({ label: "terse" })]));

  await vi.waitFor(() => {
    expect(host.step).toHaveBeenCalled();
  });
  await screen.findByRole("radio", { name: "terse" });
  expect(screen.queryByText("Changed nothing")).not.toBeInTheDocument();
});

it("says when what the variants changed could not be read", async () => {
  host.step.mockRejectedValue(new Error("git failed"));
  show(choiceOf([variant({ label: "terse" })]));

  expect(
    await screen.findByText("The changes of terse could not be read."),
  ).toBeInTheDocument();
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
  show(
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

  await screen.findByText("Script · budget reached");
  expect(boxOf("terse")).not.toHaveTextContent("2m");
  expect(boxOf("full")).toHaveTextContent("Script · 42s");
});

it("shows a variant that failed as set aside, and lets no one pick it", async () => {
  show(
    choiceOf([
      variant({ label: "terse", rank: 1 }),
      variant({ label: "broken", rank: 2, score: 0, ruledOut: "failed" }),
      variant({ label: "late", rank: 3, ruledOut: "skipped" }),
    ]),
  );

  expect(await screen.findByText("failed, set aside")).toHaveClass(
    "text-destructive",
  );
  expect(boxOf("late")).toHaveTextContent("skipped, set aside");
  await vi.waitFor(() => {
    expect(boxOf("broken")).toHaveTextContent("Changed nothing");
  });
  expect(screen.getByRole("radio", { name: "terse" })).toBeEnabled();
  expect(screen.getByRole("radio", { name: "broken" })).toBeDisabled();
  expect(screen.getByRole("radio", { name: "late" })).toBeDisabled();
});
