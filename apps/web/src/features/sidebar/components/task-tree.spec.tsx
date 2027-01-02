import type { RenameTaskInput, Task, TaskRun, WorkflowPhase } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import type { SessionRename } from "~/api/session-title.mutations";
import { TooltipProvider } from "~/components/ui/tooltip";
import { TaskTree } from "~/features/sidebar/components/task-tree";
import { withPhaseRows } from "~/features/sidebar/lib/phase-rows";
import { sessionRowKey, taskRowKey } from "~/features/sidebar/lib/row-keys";
import { toTreeRows } from "~/features/sidebar/lib/tree-rows";
import type { RowMenuPoint } from "~/features/sidebar/stores/sidebar";
import { agentsQuery } from "~/lib/agent-queries";
import { orpc } from "~/lib/host";

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost();
});

type TreeProps = {
  onOpen: (taskId: string) => void;
  newSessionDisabledReason: string | null;
  onRename: (rename: SessionRename) => void;
  onSessionFocus: (sessionId: string) => boolean;
  onSessionWake: (place: SessionPlace, at: number) => void;
  onSessionOpen: (place: SessionPlace) => void;
  onSessionOpenAgain: (sessionId: string) => void;
  onVariantOpen: (place: SessionPlace) => void;
  onTaskRename: (rename: RenameTaskInput) => void;
  onMenu: (point: RowMenuPoint) => void;
  onMarkUnread: (key: string) => void;
  onRunOpen: (run: TaskRun) => void;
  onStepOpen: (place: StepPlace) => void;
  onPhaseOpen: (place: PhasePlace) => void;
  renamingAtStart: string | null;
  runs: readonly TaskRun[];
};

type SessionPlace = { taskId: string; sessionId: string };

type StepPlace = { taskId: string; runId: string; seq: number };

type PhasePlace = SessionPlace & { phase: number };

const PHASES: readonly WorkflowPhase[] = [
  {
    index: 0,
    title: "Explore",
    status: "done",
    agents: [
      { label: "map the code", status: "done" },
      { label: "read the docs", status: "done" },
    ],
  },
  {
    index: 1,
    title: "Verify",
    status: "running",
    agents: [{ label: "check the tests", status: "running" }],
  },
];

const FIRST = "0190a4c0-0000-7000-8000-000000000001";
const SECOND = "0190a4c0-0000-7000-8000-000000000002";
const SESSION = "0190a4c0-0000-7000-9000-000000000001";
const RUN = "0190a4c0-0000-7000-a000-000000000001";

function task([id, title]: [string, string], sessions: Task["sessions"]): Task {
  return {
    id,
    title,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions,
    repoName: "platform",
    branch: null,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: "/repos/platform",
      failure: null,
    },
    state: "on",
  };
}

const TASKS = [
  task(
    [FIRST, "Fix the login"],
    [
      {
        id: SESSION,
        title: "Plan",
        status: "idle",
        markedUnread: false,
        state: "on",
        lastActiveAt: "2026-11-16T10:00:00.000Z",
        conversationMissing: false,
        agent: "claude",
      },
    ],
  ),
  task([SECOND, "Widget dark mode"], []),
];

function Tree({
  onOpen,
  newSessionDisabledReason,
  onRename,
  onSessionFocus,
  onSessionWake,
  onSessionOpen,
  onSessionOpenAgain,
  onVariantOpen,
  onTaskRename,
  onMenu,
  onMarkUnread,
  onRunOpen,
  onStepOpen,
  onPhaseOpen,
  renamingAtStart,
  runs,
}: TreeProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(renamingAtStart);
  const [menu, setMenu] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  return (
    <TaskTree
      rows={withPhaseRows(
        toTreeRows(TASKS, { expanded: expanded, folded, runs }),
        () => PHASES,
      )}
      notSent={new Set()}
      selected={selected}
      newSessionDisabledReason={newSessionDisabledReason}
      renaming={renaming}
      menu={menu}
      onMenu={(point) => {
        setMenu(point.key);
        onMenu(point);
      }}
      onTaskRename={onTaskRename}
      onMarkUnread={onMarkUnread}
      onRenameStart={setRenaming}
      onRenameEnd={(key) => {
        setRenaming((current) => (current === key ? null : current));
      }}
      onRename={onRename}
      onSessionFocus={onSessionFocus}
      onSessionWake={onSessionWake}
      onSessionOpen={onSessionOpen}
      onSessionOpenAgain={onSessionOpenAgain}
      onVariantOpen={onVariantOpen}
      onRunOpen={onRunOpen}
      onStepOpen={onStepOpen}
      onPhaseOpen={onPhaseOpen}
      onFold={vi.fn()}
      onAutomationOpen={vi.fn()}
      onHeldRunOpen={vi.fn()}
      onNavigate={(move) => {
        setSelected(move.selected);
        setExpanded((current) => {
          const next = new Set(current);
          if (move.expand !== null) next.add(move.expand);
          if (move.collapse !== null) next.delete(move.collapse);
          return next;
        });
        setFolded((current) => {
          const next = new Set(current);
          if (move.expand !== null) next.delete(move.expand);
          if (move.collapse !== null) next.add(move.collapse);
          return next;
        });
      }}
      onOpen={onOpen}
      onMove={vi.fn()}
    />
  );
}

async function renderTree(
  renamingAtStart: string | null = null,
  runs: readonly TaskRun[] = [],
) {
  const onOpen = vi.fn<(taskId: string) => void>();
  const onRename = vi.fn<(rename: SessionRename) => void>();
  const onSessionFocus = vi.fn<(sessionId: string) => boolean>(() => false);
  const onSessionWake = vi.fn<(place: SessionPlace, at: number) => void>();
  const onSessionOpen = vi.fn<(place: SessionPlace) => void>();
  const onSessionOpenAgain = vi.fn<(sessionId: string) => void>();
  const onVariantOpen = vi.fn<(place: SessionPlace) => void>();
  const onTaskRename = vi.fn<(rename: RenameTaskInput) => void>();
  const onMenu = vi.fn<(point: RowMenuPoint) => void>();
  const onMarkUnread = vi.fn<(key: string) => void>();
  const onRunOpen = vi.fn<(run: TaskRun) => void>();
  const onStepOpen = vi.fn<(place: StepPlace) => void>();
  const onPhaseOpen = vi.fn<(place: PhasePlace) => void>();
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <Tree
          onOpen={onOpen}
          newSessionDisabledReason={null}
          onRename={onRename}
          onSessionFocus={onSessionFocus}
          onSessionWake={onSessionWake}
          onSessionOpen={onSessionOpen}
          onSessionOpenAgain={onSessionOpenAgain}
          onVariantOpen={onVariantOpen}
          onTaskRename={onTaskRename}
          onMenu={onMenu}
          onMarkUnread={onMarkUnread}
          onRunOpen={onRunOpen}
          onStepOpen={onStepOpen}
          onPhaseOpen={onPhaseOpen}
          renamingAtStart={renamingAtStart}
          runs={runs}
        />
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const queryClient = new QueryClient();
  queryClient.setQueryData(agentsQuery().queryKey, { agents: AGENTS });
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const tree = await screen.findByRole("tree", { name: "Tasks" });
  if (renamingAtStart === null) tree.focus();
  return {
    unmount,
    queryClient,
    onOpen,
    onRename,
    onSessionFocus,
    onSessionWake,
    onSessionOpen,
    onSessionOpenAgain,
    onVariantOpen,
    onTaskRename,
    onMenu,
    onMarkUnread,
    onRunOpen,
    onStepOpen,
    onPhaseOpen,
    tree,
  };
}

it("shows a task's flow run as a node of its steps, and opens a script step's log on Enter", async () => {
  const run: TaskRun = {
    agent: "claude",
    taskId: FIRST,
    runId: RUN,
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 1,
    stepCount: 8,
    outputs: [],
    steps: [
      {
        agent: "claude",
        workflow: null,
        seq: 0,
        stepId: "plan",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        kept: false,
        variants: null,
        keepFailure: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        status: "success",
        target: { kind: "session", sessionId: SESSION },
        item: null,
        sub: null,
      },
      {
        agent: null,
        workflow: null,
        seq: 1,
        stepId: "tests",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        kept: false,
        variants: null,
        keepFailure: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        status: "running",
        target: { kind: "step", runId: RUN, seq: 1 },
        item: null,
        sub: null,
      },
    ],
  };
  withRoomForRows();
  const { onStepOpen, tree } = await renderTree(null, [run]);

  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });

  const node = screen.getByRole("treeitem", {
    name: "Flow /ship step 2 of 8",
  });
  expect(node).toHaveAttribute("aria-expanded", "true");
  expect(node).toHaveAttribute("aria-level", "2");
  expect(screen.getByRole("treeitem", { name: "Plan" })).toHaveAttribute(
    "aria-level",
    "3",
  );
  const step = screen.getByRole("treeitem", { name: "tests" });
  expect(step).toHaveAttribute("aria-level", "3");

  for (let press = 0; press < 3; press += 1) {
    fireEvent.keyDown(tree, { key: "ArrowDown" });
  }
  expect(tree).toHaveAttribute("aria-activedescendant", step.id);
  fireEvent.keyDown(tree, { key: "Enter" });

  expect(onStepOpen).toHaveBeenCalledExactlyOnceWith({
    taskId: FIRST,
    runId: RUN,
    seq: 1,
  });
});

function chosenRun(): TaskRun {
  const variants = [
    { label: "careful", rank: 1, status: "success" as const, seq: 0 },
    { label: "terse", rank: 2, status: "success" as const, seq: 1 },
  ].map((variant, index) => ({
    kept: index === 0 ? ("kept" as const) : ("not-kept" as const),
    skill: null,
    model: null,
    dir: null,
    documents: `variants/${variant.label}`,
    budget: null,
    budgetReached: index === 1,
    failure: null,
    worktree: index === 0 ? "try-careful" : null,
    ...variant,
  }));
  return {
    agent: "claude",
    taskId: FIRST,
    runId: RUN,
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 1,
    stepCount: 3,
    outputs: [],
    steps: variants.map(({ seq, label }) => ({
      seq,
      stepId: "try",
      workflow: null,
      round: seq,
      looped: false,
      earlierSessionIds: [],
      kept: false,
      variants,
      keepFailure: null,
      sub: null,
      lane: {
        worktree: label === "careful" ? "try-careful" : null,
        port: null,
      },
      workspace: "own",
      merge: null,
      join: null,
      resolving: null,
      agent: "claude",
      status: "success",
      target: { kind: "session", sessionId: seq === 0 ? SESSION : "gone" },
      item: { index: seq, count: 2, label },
    })),
  };
}

it("nests the variants of a step under its line, and opens a variant that was not kept on Enter", async () => {
  withRoomForRows();
  const { onStepOpen, tree } = await renderTree(null, [chosenRun()]);

  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });

  const group = screen.getByRole("treeitem", {
    name: "try · 2 variants, careful kept",
  });
  expect(group).toHaveAttribute("aria-level", "3");
  expect(group).toHaveAttribute("aria-expanded", "false");
  expect(within(group).queryByRole("link")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("treeitem", { name: "terse, not kept" }),
  ).not.toBeInTheDocument();
  fireEvent.click(within(group).getByText("try · 2 variants"));
  expect(group).toHaveAttribute("aria-expanded", "true");
  expect(within(group).getByText("careful kept")).toBeVisible();
  expect(
    within(group).queryByRole("img", { name: "Step failed" }),
  ).not.toBeInTheDocument();
  const kept = screen.getByRole("treeitem", {
    name: "careful, try-careful worktree, kept",
  });
  expect(kept).toHaveAttribute("aria-level", "4");
  expect(within(kept).getByText("try-careful")).toBeVisible();
  expect(kept).toHaveTextContent(/^careful try-careful$/u);
  expect(
    within(kept).queryByRole("img", { name: "Step failed" }),
  ).not.toBeInTheDocument();
  const terse = screen.getByRole("treeitem", { name: "terse, not kept" });
  expect(within(terse).getByRole("link", { name: "terse" })).toHaveAttribute(
    "href",
    `/tasks/${FIRST}/runs/${RUN}/steps/1`,
  );

  for (let press = 0; press < 4; press += 1) {
    fireEvent.keyDown(tree, { key: "ArrowDown" });
  }
  expect(tree).toHaveAttribute("aria-activedescendant", terse.id);
  fireEvent.keyDown(tree, { key: "Enter" });

  expect(onStepOpen).toHaveBeenCalledExactlyOnceWith({
    taskId: FIRST,
    runId: RUN,
    seq: 1,
  });
});

it("folds and unfolds a group of variants with a click anywhere on it or Enter, and opens no page", async () => {
  withRoomForRows();
  const { onStepOpen, onVariantOpen, tree } = await renderTree(null, [
    chosenRun(),
  ]);
  for (const key of ["ArrowDown", "ArrowRight", "ArrowDown", "ArrowDown"]) {
    fireEvent.keyDown(tree, { key });
  }
  const group = screen.getByRole("treeitem", { name: /^try · 2 variants/u });
  expect(tree).toHaveAttribute("aria-activedescendant", group.id);

  fireEvent.keyDown(tree, { key: "Enter" });
  expect(group).toHaveAttribute("aria-expanded", "true");
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowLeft" });
  expect(tree).toHaveAttribute("aria-activedescendant", group.id);
  expect(group).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(group);
  expect(group).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(group);
  expect(group).toHaveAttribute("aria-expanded", "false");
  expect(onStepOpen).not.toHaveBeenCalled();
  expect(onVariantOpen).not.toHaveBeenCalled();
});

it("opens the menu of a variant that played in a session, and marks it unread with U", async () => {
  withRoomForRows();
  const { onMenu, onMarkUnread, onVariantOpen, onSessionOpen, tree } =
    await renderTree(null, [chosenRun()]);
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });
  fireEvent.click(screen.getByRole("treeitem", { name: /^try · 2 variants/u }));

  fireEvent.contextMenu(screen.getByRole("treeitem", { name: /^careful/u }), {
    clientX: 12,
    clientY: 34,
  });
  expect(onMenu).toHaveBeenCalledExactlyOnceWith({
    key: `session:${FIRST}/${SESSION}`,
    x: 12,
    y: 34,
  });
  fireEvent.contextMenu(screen.getByRole("treeitem", { name: /^terse/u }));
  expect(onMenu).toHaveBeenCalledOnce();

  fireEvent.click(screen.getByRole("treeitem", { name: /^careful/u }));
  fireEvent.keyDown(tree, { key: "u" });
  expect(onMarkUnread).toHaveBeenCalledExactlyOnceWith(
    `session:${FIRST}/${SESSION}`,
  );
  fireEvent.keyDown(tree, { key: "Enter" });
  expect(onVariantOpen).toHaveBeenCalledExactlyOnceWith({
    taskId: FIRST,
    sessionId: SESSION,
  });
  expect(onSessionOpen).not.toHaveBeenCalled();
});

it("folds a flow with its chevron alone, and opens the task and unfolds its steps on its name", async () => {
  withRoomForRows();
  const { onRunOpen, onMenu, tree } = await renderTree(null, [subFlowRun()]);
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });
  const flow = screen.getByRole("treeitem", { name: /^Flow \/ship/u });
  const chevron = within(flow).getByTestId("chevron");

  fireEvent.click(chevron);
  expect(flow).toHaveAttribute("aria-expanded", "false");
  expect(onRunOpen).not.toHaveBeenCalled();
  fireEvent.click(chevron);
  expect(flow).toHaveAttribute("aria-expanded", "true");

  const name = within(flow).getByText("/ship");
  expect(name).toHaveAttribute(
    "href",
    `/tasks/${FIRST}?rename=false&graph=true&run=${subFlowRun().runId}`,
  );
  fireEvent.click(chevron);
  fireEvent.click(name);
  expect(flow).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(name);
  expect(flow).toHaveAttribute("aria-expanded", "true");
  fireEvent.keyDown(tree, { key: "Enter" });
  expect(onRunOpen).toHaveBeenCalledExactlyOnceWith(subFlowRun());

  fireEvent.contextMenu(flow, { clientX: 12, clientY: 34 });
  expect(onMenu).toHaveBeenCalledExactlyOnceWith({
    key: `run:${FIRST}/${RUN}`,
    x: 12,
    y: 34,
  });
});

it("keeps the place of a flow that stands still on a failure, since it can be tried again", async () => {
  withRoomForRows();
  const { tree } = await renderTree(null, [
    { ...subFlowRun(), status: "waiting", stop: { kind: "failed" } },
  ]);
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });

  expect(
    screen.getByRole("treeitem", { name: /^Flow \/ship step 1 of 1/u }),
  ).toBeInTheDocument();
});

it.each([
  ["success", "done"],
  ["canceled", "canceled"],
  ["running", "step 1 of 1"],
] as const)("says where a %s flow is: %s", async (status, place) => {
  withRoomForRows();
  const { tree } = await renderTree(null, [{ ...subFlowRun(), status }]);
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });

  expect(
    screen.getByRole("treeitem", { name: `Flow /ship ${place}` }),
  ).toBeInTheDocument();
});

function subFlowRun(): TaskRun {
  const CHILD = "0190a4c0-0000-7000-a000-000000000002";
  return {
    agent: "claude",
    taskId: FIRST,
    runId: RUN,
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 1,
    outputs: [],
    steps: [
      {
        agent: null,
        workflow: null,
        seq: 0,
        stepId: "final",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        kept: false,
        status: "running",
        target: { kind: "step", runId: RUN, seq: 0 },
        item: null,
        lane: null,
        workspace: "shared" as const,
        merge: null,
        join: null,
        resolving: null,
        variants: null,
        keepFailure: null,
        sub: {
          runId: CHILD,
          flowName: "final",
          status: "running",
          stop: null,
          paused: false,
          stepIndex: 0,
          stepCount: 1,
          steps: [
            {
              agent: "claude",
              workflow: null,
              seq: 0,
              stepId: "plan",
              round: 0,
              looped: false,
              earlierSessionIds: [],
              kept: false,
              status: "running",
              target: { kind: "session", sessionId: SESSION },
              item: null,
              lane: null,
              workspace: "shared" as const,
              merge: null,
              join: null,
              resolving: null,
              variants: null,
              keepFailure: null,
            },
          ],
        },
      },
    ],
  };
}

it("nests the sub-steps of a flow: step at level 4, and opens a sub-step's session on Enter", async () => {
  withRoomForRows();
  const { onSessionOpen, tree } = await renderTree(null, [subFlowRun()]);

  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });

  const final = screen.getByRole("treeitem", { name: "final · /final" });
  expect(final).toHaveAttribute("aria-level", "3");
  expect(final).toHaveAttribute("aria-expanded", "true");
  const plan = screen.getByRole("treeitem", { name: "Plan" });
  expect(plan).toHaveAttribute("aria-level", "4");

  for (let press = 0; press < 3; press += 1) {
    fireEvent.keyDown(tree, { key: "ArrowDown" });
  }
  expect(tree).toHaveAttribute("aria-activedescendant", plan.id);
  fireEvent.keyDown(tree, { key: "Enter" });

  expect(onSessionOpen).toHaveBeenCalledExactlyOnceWith({
    taskId: FIRST,
    sessionId: SESSION,
  });
});

it("shows a paused sub-flow on its step and on its run", async () => {
  withRoomForRows();
  const base = subFlowRun();
  const { tree } = await renderTree(null, [
    {
      ...base,
      steps: base.steps.map((step) => ({
        ...step,
        sub:
          step.sub === null
            ? null
            : {
                ...step.sub,
                status: "waiting" as const,
                stop: { kind: "paused" as const },
                paused: true,
              },
      })),
    },
  ]);
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });

  for (const name of [/\/ship/u, "final · /final"]) {
    expect(
      within(screen.getByRole("treeitem", { name })).getByRole("img", {
        name: "Sub-flow paused",
      }),
    ).toBeInTheDocument();
  }
});

it("shows a run pausing in its row as soon as Pause is asked", async () => {
  withRoomForRows();
  const { queryClient } = await renderTree(null, [subFlowRun()]);

  act(() => {
    void queryClient
      .getMutationCache()
      .build(queryClient, {
        mutationKey: orpc.flow.pauseRun.mutationKey(),
        mutationFn: () => new Promise(() => undefined),
      })
      .execute({ runId: subFlowRun().runId });
  });

  expect(
    within(await screen.findByRole("treeitem", { name: /\/ship/u })).getByRole(
      "img",
      { name: "Pausing" },
    ),
  ).toBeInTheDocument();
});

it("folds a flow: step on a click on its chevron, and unfolds it on the next", async () => {
  withRoomForRows();
  const { tree } = await renderTree(null, [subFlowRun()]);
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });
  const final = screen.getByRole("treeitem", { name: "final · /final" });
  const chevron = within(final).getByTestId("chevron");

  fireEvent.click(chevron);

  expect(final).toHaveAttribute("aria-expanded", "false");
  expect(
    screen.queryByRole("treeitem", { name: "Plan" }),
  ).not.toBeInTheDocument();

  fireEvent.click(chevron);

  expect(screen.getByRole("treeitem", { name: "Plan" })).toHaveAttribute(
    "aria-level",
    "4",
  );
});

function workflowRun(): TaskRun {
  return {
    ...subFlowRun(),
    steps: [
      {
        agent: "claude",
        workflow: "ship-deep",
        seq: 0,
        stepId: "deep",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        kept: false,
        status: "running",
        target: { kind: "session", sessionId: SESSION },
        item: null,
        sub: null,
        variants: null,
        keepFailure: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
      },
    ],
  };
}

function wordsOf(text: string): string {
  return (text.match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
}

it("lists the phases of a running workflow step under its session, folds them on its chevron, and opens a phase on Enter", async () => {
  withRoomForRows();
  const { onPhaseOpen, onSessionWake, tree } = await renderTree(null, [
    workflowRun(),
  ]);
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });
  const deep = screen.getByRole("treeitem", {
    name: "workflow ship-deep",
  });
  expect(deep).toHaveAttribute("aria-expanded", "true");
  const verify = screen.getByRole("treeitem", {
    name: "Verify · 1 agent, 2 of 2, running",
  });
  expect(verify).toHaveAttribute("aria-level", "4");
  expect(verify).toHaveTextContent("Verify · 1 agent 2 of 2");
  const explore = screen.getByRole("treeitem", {
    name: "Explore · 2 agents, 1 of 2, done",
  });
  expect(explore).toHaveAttribute("aria-posinset", "1");
  for (const [phase, title, place] of [
    [verify, "Verify · 1 agent", "2 of 2"],
    [explore, "Explore · 2 agents", "1 of 2"],
  ] as const) {
    expect(within(phase).getByRole("link")).toHaveTextContent(title);
    expect(within(phase).getByText(place)).toBeInTheDocument();
    expect(wordsOf(phase.getAttribute("aria-label") ?? "")).toContain(
      wordsOf(`${title} ${place}`),
    );
  }

  fireEvent.click(within(deep).getByTestId("chevron"));

  expect(deep).toHaveAttribute("aria-expanded", "false");
  expect(
    screen.queryByRole("treeitem", { name: /^Verify/ }),
  ).not.toBeInTheDocument();
  expect(onSessionWake).not.toHaveBeenCalled();

  for (const key of ["ArrowDown", "ArrowDown", "ArrowRight"]) {
    fireEvent.keyDown(tree, { key });
  }
  expect(deep).toHaveAttribute("aria-expanded", "true");
  for (let press = 0; press < 2; press += 1) {
    fireEvent.keyDown(tree, { key: "ArrowDown" });
  }
  fireEvent.keyDown(tree, { key: "Enter" });

  expect(onPhaseOpen).toHaveBeenCalledExactlyOnceWith({
    taskId: FIRST,
    sessionId: SESSION,
    phase: 1,
  });
});

it("keeps the agent of a step that differs from the task's in view, apart from the name it truncates", async () => {
  const run: TaskRun = {
    agent: "claude",
    taskId: FIRST,
    runId: RUN,
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 2,
    outputs: [],
    steps: [
      {
        agent: "codex",
        workflow: null,
        seq: 0,
        stepId: "plan",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        kept: false,
        status: "running",
        target: { kind: "session", sessionId: SESSION },
        item: null,
        variants: null,
        keepFailure: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        sub: null,
      },
      {
        agent: "codex",
        workflow: null,
        seq: 1,
        stepId: "review",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        kept: false,
        status: "waiting",
        target: { kind: "step", runId: RUN, seq: 1 },
        item: null,
        variants: null,
        keepFailure: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        sub: null,
      },
    ],
  };
  withRoomForRows();
  const { tree } = await renderTree(null, [run]);

  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });

  await screen.findAllByTitle("Codex");
  for (const [name, label] of [
    ["Plan · Codex", "Plan"],
    ["review · Codex", "review"],
  ] as const) {
    const row = screen.getByRole("treeitem", { name });
    expect(within(row).getByRole("link")).toHaveTextContent(
      new RegExp(`^${label}$`, "u"),
    );
    expect(within(row).getByTitle("Codex")).toHaveTextContent("Codex");
  }
});

it("moves the selection with the up and down arrows without opening the tasks it passes", async () => {
  const { onOpen, tree } = await renderTree();

  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowUp" });

  expect(onOpen).not.toHaveBeenCalled();
  expect(tree).toHaveAttribute(
    "aria-activedescendant",
    `row-${taskRowKey(FIRST)}`,
  );
});

it("opens the selected task on Enter", async () => {
  const { onOpen, tree } = await renderTree();
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowDown" });

  fireEvent.keyDown(tree, { key: "Enter" });

  expect(onOpen).toHaveBeenCalledExactlyOnceWith(SECOND);
});

it("opens nothing when an arrow stays put, unfolds a task or reaches a session", async () => {
  const { onOpen, tree } = await renderTree();
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  onOpen.mockClear();

  fireEvent.keyDown(tree, { key: "ArrowUp" });
  fireEvent.keyDown(tree, { key: "ArrowRight" });
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  fireEvent.keyDown(tree, { key: "ArrowLeft" });

  expect(onOpen).not.toHaveBeenCalled();
});

async function onNewSession() {
  const view = await renderTree();
  fireEvent.keyDown(view.tree, { key: "ArrowDown" });
  fireEvent.keyDown(view.tree, { key: "ArrowRight" });
  fireEvent.keyDown(view.tree, { key: "ArrowDown" });
  fireEvent.keyDown(view.tree, { key: "ArrowDown" });
  return view;
}

it("reaches New session, the last row of an expanded task, with the arrows, without opening anything", async () => {
  const { onOpen, tree } = await onNewSession();

  expect(tree).toHaveAttribute(
    "aria-activedescendant",
    `row-new-session:${FIRST}`,
  );
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  expect(tree).toHaveAttribute(
    "aria-activedescendant",
    `row-${taskRowKey(SECOND)}`,
  );
  expect(onOpen).not.toHaveBeenCalled();
});

it("folds its task and selects it from New session with the left arrow", async () => {
  const { tree } = await onNewSession();

  fireEvent.keyDown(tree, { key: "ArrowLeft" });

  expect(tree).toHaveAttribute(
    "aria-activedescendant",
    `row-${taskRowKey(FIRST)}`,
  );
});

function withRoomForRows(): void {
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(400);
  }
}

async function onSession() {
  withRoomForRows();
  const view = await renderTree();
  fireEvent.keyDown(view.tree, { key: "ArrowDown" });
  fireEvent.keyDown(view.tree, { key: "ArrowRight" });
  fireEvent.keyDown(view.tree, { key: "ArrowDown" });
  return view;
}

it("gives the focus to the terminal of the session whose row is clicked", async () => {
  const { onSessionFocus } = await onSession();
  const terminal = document.createElement("textarea");
  document.body.append(terminal);
  onSessionFocus.mockImplementation(() => {
    terminal.focus();
    return true;
  });

  fireEvent.click(screen.getByRole("link", { name: "Plan" }));

  expect(onSessionFocus).toHaveBeenCalledExactlyOnceWith(SESSION);
  expect(terminal).toHaveFocus();
  terminal.remove();
});

it("keeps the focus in the tree on a click on a session no terminal shows", async () => {
  const { tree } = await onSession();
  const elsewhere = document.createElement("button");
  document.body.append(elsewhere);
  elsewhere.focus();

  fireEvent.click(screen.getByRole("link", { name: "Plan" }));

  expect(tree).toHaveFocus();
  elsewhere.remove();
});

it("opens again the session whose row is clicked or Entered, and not a task", async () => {
  const { onSessionOpenAgain, tree } = await onSession();

  fireEvent.click(screen.getByRole("link", { name: "Plan" }));
  fireEvent.keyDown(tree, { key: "Enter" });
  fireEvent.click(screen.getByRole("link", { name: "Fix the login" }));

  expect(onSessionOpenAgain.mock.calls).toEqual([[SESSION], [SESSION]]);
});

const PLACE = { taskId: FIRST, sessionId: SESSION };

it("wakes the session whose row is clicked once, a moment after the click, saying when it was clicked", async () => {
  const { onSessionWake } = await onSession();
  vi.useFakeTimers();
  try {
    const clicked = Date.now();
    fireEvent.click(screen.getByRole("link", { name: "Plan" }), { detail: 1 });
    vi.advanceTimersByTime(299);
    expect(onSessionWake).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(onSessionWake).toHaveBeenCalledExactlyOnceWith(PLACE, clicked);
  } finally {
    vi.useRealTimers();
  }
});

it("wakes nothing on the double click that renames a session", async () => {
  const { onSessionWake } = await onSession();
  vi.useFakeTimers();
  try {
    const link = screen.getByRole("link", { name: "Plan" });
    fireEvent.click(link, { detail: 1 });
    vi.advanceTimersByTime(120);
    fireEvent.click(link, { detail: 2 });
    fireEvent.doubleClick(link, { detail: 2 });
    vi.advanceTimersByTime(1000);

    expect(onSessionWake).not.toHaveBeenCalled();
    expect(sessionTitleField()).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it("wakes nothing once an arrow moved the selection off the session that was clicked", async () => {
  const { onSessionWake, tree } = await onSession();
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole("link", { name: "Plan" }), { detail: 1 });
    vi.advanceTimersByTime(120);
    fireEvent.keyDown(tree, { key: "ArrowDown" });
    fireEvent.keyDown(tree, { key: "ArrowUp" });
    vi.advanceTimersByTime(1000);

    expect(onSessionWake).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("wakes nothing once a menu opens on the session that was clicked, so archiving it from the menu leaves no wake for an Undo", async () => {
  const { onSessionWake } = await onSession();
  vi.useFakeTimers();
  try {
    const link = screen.getByRole("link", { name: "Plan" });
    fireEvent.click(link, { detail: 1 });
    vi.advanceTimersByTime(120);
    fireEvent.contextMenu(link, { clientX: 50, clientY: 108 });
    vi.advanceTimersByTime(1000);

    expect(onSessionWake).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("wakes nothing once the tree is gone", async () => {
  const { onSessionWake, unmount } = await onSession();
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole("link", { name: "Plan" }), { detail: 1 });
    unmount();
    vi.advanceTimersByTime(1000);

    expect(onSessionWake).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("gives the focus to the terminal that shows the session Enter is pressed on", async () => {
  const { onSessionFocus, tree } = await onSession();
  const terminal = document.createElement("textarea");
  document.body.append(terminal);
  onSessionFocus.mockImplementation(() => {
    terminal.focus();
    return true;
  });

  fireEvent.keyDown(tree, { key: "Enter" });

  expect(onSessionFocus).toHaveBeenCalledExactlyOnceWith(SESSION);
  expect(terminal).toHaveFocus();
  terminal.remove();
});

it("wakes and opens nothing when the arrows reach a session, and opens it on Enter", async () => {
  const { onSessionWake, onSessionOpen, tree } = await onSession();
  vi.useFakeTimers();
  try {
    vi.advanceTimersByTime(1000);
    expect(onSessionWake).not.toHaveBeenCalled();
    expect(onSessionOpen).not.toHaveBeenCalled();

    fireEvent.keyDown(tree, { key: "Enter" });

    expect(onSessionOpen).toHaveBeenCalledExactlyOnceWith(PLACE);
    expect(onSessionWake).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("opens no session on Enter on a task", async () => {
  const { onSessionOpen, tree } = await renderTree();
  fireEvent.keyDown(tree, { key: "ArrowDown" });

  fireEvent.keyDown(tree, { key: "Enter" });

  expect(onSessionOpen).not.toHaveBeenCalled();
});

function sessionTitleField(): HTMLElement {
  return screen.getByRole("textbox", { name: "Session title" });
}

it("opens the field of a session on a double click, and renames it from there", async () => {
  const { onRename } = await onSession();

  fireEvent.doubleClick(screen.getByRole("link", { name: "Plan" }));

  expect(sessionTitleField()).toHaveFocus();
  fireEvent.change(sessionTitleField(), { target: { value: "Plan the fix" } });
  fireEvent.keyDown(sessionTitleField(), { key: "Enter" });
  expect(onRename).toHaveBeenCalledExactlyOnceWith({
    taskId: FIRST,
    sessionId: SESSION,
    title: "Plan the fix",
  });
  expect(
    screen.queryByRole("textbox", { name: "Session title" }),
  ).not.toBeInTheDocument();
});

it.each(["Escape", "Enter"])(
  "gives the focus back to the tree when %s closes the field",
  async (key) => {
    const { tree } = await onSession();
    fireEvent.doubleClick(screen.getByRole("link", { name: "Plan" }));

    fireEvent.keyDown(sessionTitleField(), { key });

    expect(tree).toHaveFocus();
  },
);

it("gives the focus to the terminal that shows the session when Enter closes its field, and to the tree on Escape", async () => {
  const { onSessionFocus, tree } = await onSession();
  const terminal = document.createElement("textarea");
  document.body.append(terminal);
  onSessionFocus.mockImplementation(() => {
    terminal.focus();
    return true;
  });
  fireEvent.doubleClick(screen.getByRole("link", { name: "Plan" }));
  onSessionFocus.mockClear();

  fireEvent.keyDown(sessionTitleField(), { key: "Enter" });

  expect(onSessionFocus).toHaveBeenCalledExactlyOnceWith(SESSION);
  expect(terminal).toHaveFocus();

  fireEvent.doubleClick(screen.getByRole("link", { name: "Plan" }));
  fireEvent.keyDown(sessionTitleField(), { key: "Escape" });

  expect(tree).toHaveFocus();
  terminal.remove();
});

it("leaves the focus where the user clicked when the field loses it", async () => {
  await onSession();
  fireEvent.doubleClick(screen.getByRole("link", { name: "Plan" }));
  const elsewhere = document.createElement("button");
  document.body.append(elsewhere);

  act(() => {
    elsewhere.focus();
  });

  expect(
    screen.queryByRole("textbox", { name: "Session title" }),
  ).not.toBeInTheDocument();
  expect(elsewhere).toHaveFocus();
  elsewhere.remove();
});

it("opens no field on a double click on a task or on New session", async () => {
  withRoomForRows();
  await onNewSession();
  fireEvent.doubleClick(screen.getByRole("link", { name: "Fix the login" }));
  fireEvent.doubleClick(screen.getByText("New session"));

  expect(
    screen.queryByRole("textbox", { name: "Session title" }),
  ).not.toBeInTheDocument();
});

it("keeps the keys and the clicks of the field from the tree", async () => {
  const { tree } = await onSession();
  fireEvent.doubleClick(screen.getByRole("link", { name: "Plan" }));
  const before = tree.getAttribute("aria-activedescendant");

  const arrow = fireEvent.keyDown(sessionTitleField(), { key: "ArrowDown" });
  fireEvent.click(sessionTitleField());
  fireEvent.doubleClick(sessionTitleField());

  expect(arrow).toBe(true);
  expect(tree).toHaveAttribute("aria-activedescendant", before ?? "");
  expect(sessionTitleField()).toHaveFocus();
});

function rowOf(name: string): HTMLElement {
  return screen.getByRole("treeitem", { name });
}

it("aims the menu at a task row on a right click, at the pointer, without selecting it", async () => {
  const { onMenu, onOpen, tree } = await renderTree();
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  onOpen.mockClear();

  const shown = fireEvent.contextMenu(screen.getByText("Widget dark mode"), {
    clientX: 40,
    clientY: 80,
  });

  expect(shown).toBe(false);
  expect(onMenu).toHaveBeenCalledExactlyOnceWith({
    key: taskRowKey(SECOND),
    x: 40,
    y: 80,
  });
  expect(rowOf("Widget dark mode")).toHaveAttribute("data-menu", "true");
  expect(rowOf("Widget dark mode")).toHaveAttribute("aria-selected", "false");
  expect(tree).toHaveAttribute(
    "aria-activedescendant",
    `row-${taskRowKey(FIRST)}`,
  );
  expect(onOpen).not.toHaveBeenCalled();
});

it("aims the menu at a session row without selecting it", async () => {
  const { onMenu, onSessionWake } = await onSession();
  fireEvent.keyDown(screen.getByRole("tree"), { key: "ArrowUp" });

  fireEvent.contextMenu(screen.getByRole("link", { name: "Plan" }), {
    clientX: 50,
    clientY: 108,
  });

  expect(onMenu).toHaveBeenCalledExactlyOnceWith({
    key: sessionRowKey(FIRST, SESSION),
    x: 50,
    y: 108,
  });
  expect(rowOf("Plan")).toHaveAttribute("aria-selected", "false");
  expect(rowOf("Plan")).toHaveAttribute("data-menu", "true");
  expect(onSessionWake).not.toHaveBeenCalled();
});

it("opens no menu on a section label or on New session, nor the native one", async () => {
  withRoomForRows();
  const { onMenu } = await onNewSession();

  const onLabel = fireEvent.contextMenu(screen.getByText("Tasks"));
  const onNew = fireEvent.contextMenu(screen.getByText("New session"));

  expect(onLabel).toBe(false);
  expect(onNew).toBe(false);
  expect(onMenu).not.toHaveBeenCalled();
});

it("keeps the focus where it is on a right click or a Control click, and not on a plain click", async () => {
  await renderTree();
  const title = screen.getByText("Widget dark mode");

  const right = fireEvent.mouseDown(title, { button: 2 });
  const control = fireEvent.mouseDown(title, { button: 0, ctrlKey: true });
  const plain = fireEvent.mouseDown(title, { button: 0 });

  expect(right).toBe(false);
  expect(control).toBe(false);
  expect(plain).toBe(true);
});

it("leaves a right click in the rename field to the field", async () => {
  withRoomForRows();
  const { onMenu } = await renderTree(taskRowKey(FIRST));
  const field = await screen.findByRole("textbox", { name: "Task title" });

  const down = fireEvent.mouseDown(field, { button: 2 });
  const shown = fireEvent.contextMenu(field);

  expect(down).toBe(true);
  expect(shown).toBe(true);
  expect(onMenu).not.toHaveBeenCalled();
});

it("renames a task from its field, and gives the focus back to the tree", async () => {
  withRoomForRows();
  const { onTaskRename, tree } = await renderTree(taskRowKey(FIRST));
  const field = await screen.findByRole("textbox", { name: "Task title" });
  expect(field).toHaveFocus();

  fireEvent.change(field, { target: { value: "Fix the signup" } });
  fireEvent.keyDown(field, { key: "Enter" });

  expect(onTaskRename).toHaveBeenCalledExactlyOnceWith({
    taskId: FIRST,
    title: "Fix the signup",
  });
  expect(
    screen.queryByRole("textbox", { name: "Task title" }),
  ).not.toBeInTheDocument();
  expect(tree).toHaveFocus();
});

it("marks the selected row unread on U", async () => {
  const { onMarkUnread, tree } = await onSession();

  const pressed = fireEvent.keyDown(tree, { key: "u", code: "KeyU" });

  expect(pressed).toBe(false);
  expect(onMarkUnread).toHaveBeenCalledExactlyOnceWith(
    sessionRowKey(FIRST, SESSION),
  );
  expect(tree).toHaveAttribute(
    "aria-activedescendant",
    `row-${sessionRowKey(FIRST, SESSION)}`,
  );
});

it("marks nothing on U on a task row, which has no Mark as unread", async () => {
  const { onMarkUnread, tree } = await renderTree();
  fireEvent.keyDown(tree, { key: "ArrowDown" });

  fireEvent.keyDown(tree, { key: "u", code: "KeyU" });

  expect(onMarkUnread).not.toHaveBeenCalled();
});

it("marks nothing on U with no row selected", async () => {
  const { onMarkUnread, tree } = await renderTree();

  fireEvent.keyDown(tree, { key: "u", code: "KeyU" });

  expect(onMarkUnread).not.toHaveBeenCalled();
});

it("marks nothing on U with a modifier, held down, or while composing", async () => {
  const { onMarkUnread, tree } = await onSession();

  fireEvent.keyDown(tree, { key: "u", code: "KeyU", metaKey: true });
  fireEvent.keyDown(tree, { key: "u", code: "KeyU", repeat: true });
  fireEvent.keyDown(tree, { key: "u", code: "KeyU", isComposing: true });

  expect(onMarkUnread).not.toHaveBeenCalled();
});

it("marks nothing on a U typed in the rename field", async () => {
  const { onMarkUnread } = await onSession();
  fireEvent.doubleClick(screen.getByRole("link", { name: "Plan" }));

  fireEvent.keyDown(sessionTitleField(), { key: "u", code: "KeyU" });

  expect(onMarkUnread).not.toHaveBeenCalled();
});
