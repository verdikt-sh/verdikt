import { ORPCError } from "@orpc/client";
import type {
  FlowRun,
  FlowRunStepRead,
  RunAgainInput,
  RunAgainView,
  ServerSignIn,
  TaskRun,
  PreparedStart,
  StepScriptRun,
  StepsOfRun,
  StepTarget,
  SubFlowRun,
  ToolCall,
} from "@repo/sdk";
import type { ShortcutFired } from "@repo/sdk/electron-bridge";
import type {
  LeftConflictRead,
  VariantStepInput,
  VariantStepRead,
} from "@repo/sdk/variant";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useRouterState,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { SAME_LABELS } from "~/__tests__/run-again";
import { flowTrust, startTool, startTools, toolCall } from "~/__tests__/tools";
import { useFlowRunAt } from "~/api/flow.queries";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { DecisionStage } from "~/features/task-work/components/decision-stage";
import { FlowStrip } from "~/features/task-work/components/flow-strip";
import { flowRunQuery } from "~/lib/host-queries";
import { stepLines } from "~/lib/step-runs";

const NOTHING_ASKED: PreparedStart = {
  flow: "ship",
  refused: null,
  missing: [],
  missingAgents: [],
  secrets: [],
  tools: null,
  signIns: [],
  flowTrusts: [],
  questions: [],
  permissionMode: null,
};

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const NEXT_ID = "0190a4c0-0000-7000-9000-000000000002";

const PLAYED = {
  round: 0,
  looped: false,
  earlierSessionIds: [],
  kept: false,
  item: null,
  lane: null,
  workspace: "shared" as const,
  merge: null,
  join: null,
  resolving: null,
  agent: null,
  keepFailure: null,
  workflow: null,
  variants: null,
  status: "running" as const,
};

const host = vi.hoisted(() => ({
  stepsOfRun: vi.fn<(input: { runId: string }) => Promise<StepsOfRun | null>>(),
  run: vi.fn<(input: { sessionId: string }) => Promise<FlowRun | null>>(),
  next: vi.fn<
    (input: { sessionId: string; fromStep: number }) => Promise<FlowRun>
  >(),
  runStep:
    vi.fn<
      (input: { runId: string; seq: number }) => Promise<FlowRunStepRead>
    >(),
  enterOutput:
    vi.fn<
      (input: {
        runId: string;
        seq: number;
        key: string;
        value: string;
      }) => Promise<{ handled: boolean }>
    >(),
  rerunStep:
    vi.fn<
      (input: {
        runId: string;
        seq: number;
      }) => Promise<{ target: StepTarget | null }>
    >(),
  continueStep:
    vi.fn<
      (input: {
        runId: string;
        seq: number;
      }) => Promise<{ target: StepTarget | null }>
    >(),
  oneMoreRound:
    vi.fn<
      (input: {
        runId: string;
        seq: number;
      }) => Promise<{ target: StepTarget | null }>
    >(),
  answerStep:
    vi.fn<
      (input: {
        runId: string;
        seq: number;
        answer: string;
        fields: Record<string, string>;
      }) => Promise<{ handled: boolean }>
    >(),
  approveStep:
    vi.fn<
      (input: {
        runId: string;
        seq: number;
      }) => Promise<{ target: StepTarget | null }>
    >(),
  rejectStep:
    vi.fn<
      (input: { runId: string; seq: number }) => Promise<{ handled: boolean }>
    >(),
  skipStep:
    vi.fn<
      (input: {
        runId: string;
        seq: number;
      }) => Promise<{ target: StepTarget | null }>
    >(),
  leaveLaneOut:
    vi.fn<
      (input: {
        runId: string;
        seq: number;
        lane: string;
      }) => Promise<{ handled: boolean }>
    >(),
  restartRun:
    vi.fn<
      (input: {
        runId: string;
        index: number;
        args: string | null;
      }) => Promise<{ target: StepTarget | null }>
    >(),
  leftConflict:
    vi.fn<(input: { taskId: string }) => Promise<LeftConflictRead>>(),
  pauseRun:
    vi.fn<(input: { runId: string }) => Promise<{ handled: boolean }>>(),
  resumeRun:
    vi.fn<
      (input: { runId: string }) => Promise<{ target: StepTarget | null }>
    >(),
  stopRun: vi.fn<(input: { runId: string }) => Promise<{ handled: boolean }>>(),
  runAgainView:
    vi.fn<
      (input: {
        runId: string;
        from?: string | null | undefined;
      }) => Promise<RunAgainView>
    >(),
  prepare: vi.fn<(input: unknown) => Promise<PreparedStart>>(),
  trust: vi.fn<(input: unknown) => Promise<{ trusted: number }>>(),
  signIn: vi.fn<(input: unknown) => Promise<ServerSignIn>>(),
  signInSettled: vi.fn<(input: unknown) => Promise<{ signedIn: boolean }>>(),
  runAgain: vi.fn<
    (
      input: Omit<RunAgainInput, "from"> & {
        from?: RunAgainInput["from"] | undefined;
      },
    ) => Promise<{ target: StepTarget | null }>
  >(),
  taskRuns:
    vi.fn<(input: { taskIds: string[] }) => Promise<{ runs: TaskRun[] }>>(),
  variantStep: vi.fn<(input: VariantStepInput) => Promise<VariantStepRead>>(),
  step: vi.fn<(input: unknown) => Promise<StepScriptRun | null>>(),
  taskCalls: vi.fn<(input: unknown) => Promise<{ calls: ToolCall[] }>>(),
  shortcuts: new Set<(fired: ShortcutFired) => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    {
      flow: {
        run: host.run,
        stepsOfRun: host.stepsOfRun,
        next: host.next,
        runStep: host.runStep,
        enterOutput: host.enterOutput,
        rerunStep: host.rerunStep,
        continueStep: host.continueStep,
        oneMoreRound: host.oneMoreRound,
        answerStep: host.answerStep,
        approveStep: host.approveStep,
        rejectStep: host.rejectStep,
        skipStep: host.skipStep,
        leaveLaneOut: host.leaveLaneOut,
        restartRun: host.restartRun,
        pauseRun: host.pauseRun,
        resumeRun: host.resumeRun,
        stopRun: host.stopRun,
        runAgainView: host.runAgainView,
        runAgain: host.runAgain,
        prepareAgain: host.prepare,
        trustAgain: host.trust,
        taskRuns: host.taskRuns,
      },
      mcpServer: {
        signInAgain: host.signIn,
        signInSettledAgain: host.signInSettled,
      },
      script: { runs: () => Promise.resolve({ runs: [] }), step: host.step },
      tool: { taskCalls: host.taskCalls },
      variant: { leftConflict: host.leftConflict, step: host.variantStep },
    },
    {
      onShortcut: (listener: (fired: ShortcutFired) => void) => {
        host.shortcuts.add(listener);
        return () => {
          host.shortcuts.delete(listener);
        };
      },
    },
  );
});

interface RunAt {
  stepIndex: number;
  missing?: string[];
  transition?: "goes-on" | "waits";
  next?: StepTarget | null;
}

function runAt({
  stepIndex,
  missing = [],
  transition = "waits",
  next = null,
}: RunAt): FlowRun {
  return {
    runId: "run-1",
    status: "running",
    flowName: "ship",
    source: null,
    steps: [
      {
        kind: "skill",
        id: "research",
        skill: "research",
        version: null,
        args: null,
        prompt: "/research",
        transition,
        status: transition === "goes-on" ? "running" : null,
        round: 0,
      },
      {
        kind: "skill",
        id: "implement",
        skill: "implement",
        version: null,
        args: null,
        prompt: "/implement",
        transition: "waits",
        status: null,
        round: 0,
      },
      {
        kind: "skill",
        id: "review",
        skill: "review",
        version: null,
        args: null,
        prompt: "/review",
        transition: "waits",
        status: null,
        round: 0,
      },
    ],
    seq: stepIndex,
    stepIndex,
    round: 0,
    missing,
    continues: false,
    skipTo: [],
    reruns: [],
    stop: null,
    conflict: null,
    suspension: null,
    answer: null,
    paused: false,
    done: stepIndex === 2,
    upcoming: stepIndex === 2 ? null : stepIndex + 1,
    next,
    parent: null,
  };
}

beforeEach(() => {
  host.step.mockReset();
  host.step.mockResolvedValue(SCRIPT_RAN);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.run.mockReset();
  host.stepsOfRun.mockReset();
  host.stepsOfRun.mockResolvedValue(null);
  host.next.mockReset();
  host.runStep.mockReset();
  host.enterOutput.mockReset();
  host.rerunStep.mockReset();
  host.continueStep.mockReset();
  host.oneMoreRound.mockReset();
  host.answerStep.mockReset();
  host.approveStep.mockReset();
  host.rejectStep.mockReset();
  host.skipStep.mockReset();
  host.leaveLaneOut.mockReset();
  host.leftConflict.mockReset();
  host.leftConflict.mockResolvedValue(null);
  host.restartRun.mockReset();
  host.pauseRun.mockReset();
  host.resumeRun.mockReset();
  host.stopRun.mockReset();
  host.runAgainView.mockReset();
  host.runAgain.mockReset();
  host.prepare.mockReset();
  host.prepare.mockResolvedValue(NOTHING_ASKED);
  host.trust.mockReset();
  host.signIn.mockReset();
  host.signInSettled.mockReset();
  host.trust.mockResolvedValue({ trusted: 1 });
  host.taskCalls.mockReset();
  host.taskRuns.mockReset();
  host.taskRuns.mockResolvedValue({ runs: [] });
  host.shortcuts.clear();
  return () => {
    vi.unstubAllGlobals();
  };
});

function press(id: ShortcutFired["id"]): void {
  act(() => {
    for (const listener of host.shortcuts) listener({ id, index: 0 });
  });
}

function Stage({ target }: { target: StepTarget }) {
  const { run } = useFlowRunAt(target);
  return (run?.suspension ?? null) === null || run === null ? null : (
    <DecisionStage taskId={TASK_ID} run={run} />
  );
}

function renderStrip(
  target: StepTarget = { kind: "session", sessionId: SESSION_ID },
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <FlowStrip taskId={TASK_ID} target={target} offersNextStep />
            <Stage target={target} />
          </TooltipProvider>
          <ToasterMount />
        </QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({
      initialEntries: [
        target.kind === "session"
          ? `/tasks/${TASK_ID}/sessions/${target.sessionId}`
          : `/tasks/${TASK_ID}/runs/${target.runId}/steps/${String(target.seq)}`,
      ],
    }),
  });
  render(<RouterProvider router={router} />);
  return { queryClient, router };
}

it("shows nothing for a session that runs no flow", async () => {
  host.run.mockResolvedValue(null);
  renderStrip();

  await vi.waitFor(() => {
    expect(host.run).toHaveBeenCalledWith({ sessionId: SESSION_ID });
  });
  expect(
    screen.queryByRole("region", { name: "Flow" }),
  ).not.toBeInTheDocument();
});

it("shows the flow, the current step and the next skill on a step that waits", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("/ship");
  expect(strip).toHaveTextContent("Step 1 of 3");
  expect(strip).not.toHaveTextContent("Goes on by itself");
  expect(
    screen.getByRole("button", { name: "Next step: /implement" }),
  ).toBeInTheDocument();
});

it("shows where the run's flow was read: its base ref and commit, or the working tree", async () => {
  host.run.mockResolvedValue({
    ...runAt({ stepIndex: 0 }),
    source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5" },
  });
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("/shiporigin/main");
});

it("shows the version of the skill the step runs", async () => {
  const run = runAt({ stepIndex: 0 });
  host.run.mockResolvedValue({
    ...run,
    steps: run.steps.map((step) =>
      step.kind === "skill"
        ? {
            ...step,
            version: {
              skill: step.skill,
              level: "project" as const,
              digest: "3fa9c1b7e2".repeat(6),
            },
          }
        : step,
    ),
  });
  renderStrip();

  expect(await screen.findByText("skill 3fa9c1b")).toHaveAttribute(
    "title",
    "This step runs the project skill /research as it was when the run started.",
  );
});

it("shows no version for a run that kept no skill", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  renderStrip();

  await screen.findByRole("region", { name: "Flow" });
  expect(screen.queryByText(/^skill /u)).not.toBeInTheDocument();
});

it("says so for a run read from the working tree", async () => {
  host.run.mockResolvedValue({
    ...runAt({ stepIndex: 0 }),
    source: { kind: "working-tree" },
  });
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("/shipworking tree");
});

it("says a step goes on by itself, and still offers Next step", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, transition: "goes-on" }));
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("Step 1 of 3");
  await userEvent.hover(within(strip).getByText("Goes on by itself"));
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "Goes on by itself",
  );
  expect(
    screen.getByRole("button", { name: "Next step: /implement" }),
  ).toBeInTheDocument();
});

it("starts the next step with Next step and follows it to the session of that step", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.next.mockResolvedValue(
    runAt({
      stepIndex: 0,
      transition: "waits",
      next: { kind: "session", sessionId: NEXT_ID },
    }),
  );
  const { router } = renderStrip();

  fireEvent.click(
    await screen.findByRole("button", { name: "Next step: /implement" }),
  );

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
  expect(host.next).toHaveBeenCalledExactlyOnceWith({
    sessionId: SESSION_ID,
    fromStep: 0,
  });
});

it("follows a step that goes on by itself to the session of the next step", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, transition: "goes-on" }));
  const { queryClient, router } = renderStrip();
  await screen.findByRole("button", { name: "Next step: /implement" });

  host.run.mockResolvedValue(
    runAt({
      stepIndex: 0,
      transition: "goes-on",
      next: { kind: "session", sessionId: NEXT_ID },
    }),
  );
  await queryClient.invalidateQueries();

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
});

it("shows the session of a step already ended with a link to the next step's session, and stays on it", async () => {
  host.run.mockResolvedValue(
    runAt({
      stepIndex: 0,
      transition: "waits",
      next: { kind: "session", sessionId: NEXT_ID },
    }),
  );
  const { router } = renderStrip();

  const link = await screen.findByRole("link", {
    name: "Open step 2: /implement",
  });
  expect(link).toHaveAttribute("href", `/tasks/${TASK_ID}/sessions/${NEXT_ID}`);
  expect(screen.getByRole("region", { name: "Flow" })).toHaveTextContent(
    "Step 1 of 3",
  );
  expect(
    screen.queryByRole("button", { name: /Next step/u }),
  ).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe(
    `/tasks/${TASK_ID}/sessions/${SESSION_ID}`,
  );
});

it("stays on a step opened again after it ended, though it was still running when last seen", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(
    flowRunQuery(SESSION_ID).queryKey,
    runAt({ stepIndex: 0, transition: "goes-on" }),
  );
  await queryClient.invalidateQueries();
  host.run.mockResolvedValue(
    runAt({
      stepIndex: 0,
      transition: "goes-on",
      next: { kind: "session", sessionId: NEXT_ID },
    }),
  );
  const { router } = renderStrip(undefined, queryClient);

  await screen.findByRole("link", { name: "Open step 2: /implement" });
  expect(router.state.location.pathname).toBe(
    `/tasks/${TASK_ID}/sessions/${SESSION_ID}`,
  );
});

it.each(["running", "waiting"] as const)(
  "keeps the place of a last step whose session is not over, instead of Done (%s)",
  async (status) => {
    host.run.mockResolvedValue({ ...runAt({ stepIndex: 2 }), status });
    renderStrip();

    const strip = await screen.findByRole("region", { name: "Flow" });
    expect(strip).toHaveTextContent("Step 3 of 3");
    expect(strip).not.toHaveTextContent("Done");
    expect(
      screen.queryByRole("button", { name: /next step/iu }),
    ).not.toBeInTheDocument();
  },
);

it("shows Done in place of the count and the button once the last step is over", async () => {
  host.run.mockResolvedValue({ ...runAt({ stepIndex: 2 }), status: "success" });
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("Done");
  expect(strip).not.toHaveTextContent("Step 3 of 3");
  expect(
    screen.queryByRole("button", { name: /next step/iu }),
  ).not.toBeInTheDocument();
});

it("says the next step could not start when the host refuses it", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.next.mockRejectedValue(new Error("refused"));
  renderStrip();

  fireEvent.click(
    await screen.findByRole("button", { name: "Next step: /implement" }),
  );

  expect(
    await screen.findByText("The next step could not start."),
  ).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Flow" })).toHaveTextContent(
    "Step 1 of 3",
  );
});

function argsRun(): FlowRun {
  return {
    runId: "run-1",
    status: "running",
    flowName: "rpi-flow",
    source: null,
    steps: [
      {
        kind: "skill",
        id: "rpi",
        skill: "rpi",
        version: null,
        args: "create-research-questions flow: design-discussion. $ARGUMENTS",
        prompt:
          "/rpi create-research-questions flow: design-discussion. TECH-1234 add X",
        transition: "goes-on",
        status: null,
        round: 0,
      },
      {
        kind: "skill",
        id: "rpi",
        skill: "rpi",
        version: null,
        args: "create-research-questions flow: design-discussion. $ARGUMENTS",
        prompt:
          "/rpi create-research-questions flow: design-discussion. TECH-1234 add X",
        transition: "goes-on",
        status: null,
        round: 0,
      },
      {
        kind: "skill",
        id: "rpi",
        skill: "rpi",
        version: null,
        args: "create-research",
        prompt: "/rpi create-research",
        transition: "goes-on",
        status: null,
        round: 0,
      },
    ],
    seq: 1,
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
    upcoming: 2,
    next: null,
    parent: null,
  };
}

it("names the next step by its skill and its args, so steps of one skill read apart", async () => {
  host.run.mockResolvedValue(argsRun());
  renderStrip();

  expect(
    await screen.findByRole("button", {
      name: "Next step: /rpi create-research",
    }),
  ).toBeInTheDocument();
});

it("cuts a long args with an ellipsis, and gives the full prompt in a tooltip", async () => {
  const run = argsRun();
  host.run.mockResolvedValue({ ...run, seq: 0, stepIndex: 0, upcoming: 1 });
  renderStrip();

  const next = await screen.findByRole("button", {
    name: "Next step: /rpi create-research-questions flow: design-…",
  });
  act(() => {
    next.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "/rpi create-research-questions flow: design-discussion. TECH-1234 add X",
  );
});

it("shows $ARGUMENTS as an ellipsis in a short args", async () => {
  const run = argsRun();
  host.run.mockResolvedValue({
    ...run,
    seq: 0,
    stepIndex: 0,
    upcoming: 1,
    missing: [],
    next: { kind: "session", sessionId: NEXT_ID },
    steps: run.steps.map((step, index) =>
      index === 1 && step.kind === "skill"
        ? { ...step, args: "scope $ARGUMENTS" }
        : step,
    ),
  });
  renderStrip();

  expect(
    await screen.findByRole("link", { name: "Open step 2: /rpi scope …" }),
  ).toBeInTheDocument();
});

function scriptRun(next: StepTarget | null): FlowRun {
  return {
    runId: "run-1",
    status: "running",
    flowName: "ship",
    source: null,
    steps: [
      {
        kind: "skill",
        id: "implement",
        skill: "implement",
        version: null,
        args: null,
        prompt: "/implement",
        transition: "goes-on",
        status: null,
        round: 0,
      },
      {
        kind: "script",
        id: "tests",
        path: "scripts/check.sh",
        transition: "goes-on",
        outputs: {},
        status: "running",
        round: 0,
      },
      {
        kind: "skill",
        id: "review",
        skill: "review",
        version: null,
        args: null,
        prompt: "/review",
        transition: "waits",
        status: null,
        round: 0,
      },
    ],
    seq: 1,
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
    upcoming: 2,
    next,
    parent: null,
  };
}

it("keeps the place of the step, with no button, no Done and no word on how it goes on, when a script step failed the run", async () => {
  host.runStep.mockResolvedValue({
    run: { ...scriptRun(null), status: "failed", done: true },
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const strip = await screen.findByRole("region", { name: "Flow" });
  await expect.poll(() => strip.textContent).toContain("Step 2 of 3");
  expect(strip).not.toHaveTextContent("Goes on by itself");
  expect(strip).not.toHaveTextContent("Done");
  expect(
    screen.queryByRole("button", { name: /next step/iu }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it.each([
  { paused: false, goesOn: true },
  { paused: true, goesOn: false },
])(
  "keeps the place of a last step that still runs, instead of Done (paused: $paused)",
  async ({ paused, goesOn }) => {
    host.runStep.mockResolvedValue({
      run: { ...scriptRun(null), done: true, paused },
      seq: 1,
      taskId: TASK_ID,
    });
    renderStrip({ kind: "step", runId: "run-1", seq: 1 });

    const strip = await screen.findByRole("region", { name: "Flow" });
    expect(strip).toHaveTextContent("Step 2 of 3");
    expect(strip).not.toHaveTextContent("Done");
    expect(strip.textContent.includes("Goes on by itself")).toBe(goesOn);
  },
);

it("does not say a step goes on by itself while its flow is paused", async () => {
  host.runStep.mockResolvedValue({
    run: { ...scriptRun(null), paused: true },
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("Step 2 of 3");
  expect(strip).not.toHaveTextContent("Goes on by itself");
});

it("says Canceled at an earlier step of a flow stopped by hand, and still opens the step after it", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...scriptRun(null),
      status: "canceled",
      done: false,
      upcoming: 2,
      next: { kind: "session", sessionId: NEXT_ID },
    },
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("Canceled");
  expect(strip).not.toHaveTextContent("Step 2 of 3");
  expect(
    within(strip).getByRole("link", { name: /^Open step 3: / }),
  ).toBeInTheDocument();
});

it("says Canceled, not Done, for a flow stopped by hand", async () => {
  host.runStep.mockResolvedValue({
    run: { ...scriptRun(null), status: "canceled", done: false },
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("Canceled");
  expect(strip).not.toHaveTextContent("Done");
});

it("shows a script step through its run, with a Log badge that says how it runs, and no Next step", async () => {
  host.runStep.mockResolvedValue({
    run: scriptRun(null),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(host.runStep).toHaveBeenCalledWith({ runId: "run-1", seq: 1 });
  expect(host.run).not.toHaveBeenCalled();
  expect(strip).toHaveTextContent("Step 2 of 3");
  expect(strip).toHaveTextContent("Goes on by itself");
  expect(
    screen.queryByRole("button", { name: /Next step/u }),
  ).not.toBeInTheDocument();
  const badge = screen.getByText("Log");
  act(() => {
    badge.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "Runs as you, with the network. Trust is its permission.",
  );
});

it("names a script step by its name, and follows the run to a script step that started", async () => {
  host.run.mockResolvedValue({
    ...scriptRun(null),
    seq: 0,
    stepIndex: 0,
    upcoming: 1,
    missing: [],
  });
  const { queryClient, router } = renderStrip();
  expect(
    await screen.findByRole("button", {
      name: "Next step: tests",
    }),
  ).toBeInTheDocument();

  host.run.mockResolvedValue({
    ...scriptRun({ kind: "step", runId: "run-1", seq: 1 }),
    seq: 0,
    stepIndex: 0,
    upcoming: 1,
    missing: [],
  });
  await queryClient.invalidateQueries();

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/runs/run-1/steps/1`,
    );
  });
});

it("says which required output a held step misses, offers no Next step, and enters its value", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, missing: ["pr_url"] }));
  host.enterOutput.mockResolvedValue({ handled: true });
  renderStrip();

  const banner = await screen.findByRole("status");
  expect(banner).toHaveTextContent("pr_url missing");
  expect(
    screen.queryByRole("button", { name: "Next step: /implement" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Enter the value" }));
  fireEvent.change(screen.getByLabelText("pr_url"), {
    target: { value: " https://github.com/acme/platform/pull/7 " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  await vi.waitFor(() => {
    expect(host.enterOutput).toHaveBeenCalledExactlyOnceWith({
      runId: "run-1",
      seq: 0,
      key: "pr_url",
      value: "https://github.com/acme/platform/pull/7",
    });
  });
  expect(
    await screen.findByRole("button", { name: "Enter the value" }),
  ).toBeInTheDocument();
});

it("says the value could not be entered when the step no longer misses it", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, missing: ["pr_url"] }));
  host.enterOutput.mockResolvedValue({ handled: false });
  renderStrip();

  fireEvent.click(
    await screen.findByRole("button", { name: "Enter the value" }),
  );
  fireEvent.change(screen.getByLabelText("pr_url"), {
    target: { value: "https://github.com/acme/platform/pull/7" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  expect(
    await screen.findByText("The value could not be entered."),
  ).toBeInTheDocument();
});

it("follows a rerun step to its new session once the old session's strip has left the screen", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, missing: ["pr_url"] }));
  const answer = Promise.withResolvers<{ target: StepTarget }>();
  host.rerunStep.mockReturnValue(answer.promise);
  const { queryClient, router } = renderStrip();

  fireEvent.click(
    await screen.findByRole("button", { name: "Rerun the step" }),
  );
  act(() => {
    queryClient.setQueryData(flowRunQuery(SESSION_ID).queryKey, null);
  });
  await vi.waitFor(() => {
    expect(
      screen.queryByRole("button", { name: "Rerun the step" }),
    ).not.toBeInTheDocument();
  });
  answer.resolve({ target: { kind: "session", sessionId: NEXT_ID } });

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
});

it("stays where the user went while the step was rerun", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, missing: ["pr_url"] }));
  const answer = Promise.withResolvers<{ target: StepTarget }>();
  host.rerunStep.mockReturnValue(answer.promise);
  const { router } = renderStrip();
  fireEvent.click(
    await screen.findByRole("button", { name: "Rerun the step" }),
  );
  await act(() => router.navigate({ to: "/" }));

  await act(async () => {
    answer.resolve({ target: { kind: "session", sessionId: NEXT_ID } });
    await answer.promise;
  });

  expect(router.state.location.pathname).toBe("/");
});

it("reruns a held step and follows it to its new session", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, missing: ["pr_url"] }));
  host.rerunStep.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  const { router } = renderStrip();

  fireEvent.click(
    await screen.findByRole("button", { name: "Rerun the step" }),
  );

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
  expect(host.rerunStep).toHaveBeenCalledExactlyOnceWith({
    runId: "run-1",
    seq: 0,
  });
});

function loopRun(over: Partial<FlowRun>): FlowRun {
  const run = runAt({ stepIndex: 0 });
  return {
    ...run,
    steps: run.steps.map((step, index) => ({
      ...step,
      status: (["running", "skipped", null] as const)[index] ?? null,
      round: index === 0 ? 2 : 0,
    })),
    seq: 4,
    round: 2,
    ...over,
  };
}

it("names the step a next: goes to, and starts it from the step's place in play order", async () => {
  host.run.mockResolvedValue(loopRun({ upcoming: 2 }));
  host.next.mockResolvedValue(loopRun({ upcoming: 2 }));
  renderStrip();

  fireEvent.click(
    await screen.findByRole("button", { name: "Next step: /review" }),
  );

  await vi.waitFor(() => {
    expect(host.next).toHaveBeenCalledExactlyOnceWith({
      sessionId: SESSION_ID,
      fromStep: 4,
    });
  });
});

it("offers a plain Next step while the step's answer, and so the next step, is not known", async () => {
  host.run.mockResolvedValue(loopRun({ upcoming: null }));
  renderStrip();

  expect(
    await screen.findByRole("button", { name: "Next step" }),
  ).toBeInTheDocument();
});

const RESEARCH_ROUNDS: StepsOfRun = {
  startedAt: "2026-12-18T10:00:00.000Z",
  source: null,
  inputs: [],
  steps: [
    {
      agent: "claude",
      id: "research",
      kind: "skill",
      does: "research",
      next: [{ answer: null, to: "research", taken: true }],
      status: "running",
      session: "new",
      max: 3,
      stepRuns: [0, 2, 4].map((seq, round) => ({
        agent: "claude",
        workflow: null,
        seq,
        stepId: "research",
        round,
        looped: true,
        earlierSessionIds: [],
        attempts: [],
        kept: false,
        variants: null,
        keepFailure: null,
        status: seq === 4 ? "running" : "success",
        target: { kind: "session", sessionId: `research-${String(seq)}` },
        item: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        outputs: [],
        answer: null,
        startedAt: "2026-12-18T10:00:00.000Z",
        endedAt: seq === 4 ? null : "2026-12-18T10:00:30.000Z",
      })),
    },
  ],
};

it("shows the step without its round, and the state of each step, skipped ones too, in a tooltip, as the list of the task page reads it", async () => {
  host.run.mockResolvedValue(loopRun({}));
  host.stepsOfRun.mockResolvedValue(RESEARCH_ROUNDS);
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("Step 1 of 3");
  expect(strip).not.toHaveTextContent(/, round/u);
  act(() => {
    screen.getByText(/Step 1 of 3/u).focus();
  });
  const steps = await screen.findByRole("list", { name: "Steps of the run" });
  await vi.waitFor(() => {
    expect(steps).toHaveTextContent("1. /research: round 3 of 4");
  });
  expect(
    stepLines({ run: RESEARCH_ROUNDS, scripts: [], runSteps: [] })[0]?.state,
  ).toBe("round 3 of 4");
  expect(steps).toHaveTextContent("2. /implement: Skipped");
  expect(steps).toHaveTextContent("3. /review: Not reached");
});

it("offers the rounds of the step shown in a menu once it played more than once", async () => {
  host.run.mockResolvedValue(loopRun({}));
  host.stepsOfRun.mockResolvedValue(RESEARCH_ROUNDS);
  renderStrip();

  expect(
    await screen.findByRole("button", { name: /^research · round 3 of 4/u }),
  ).toBeInTheDocument();
});

it("says which answer a step gave that its next: does not list, offers no Next step, and reruns the step", async () => {
  host.runStep.mockResolvedValue({
    run: loopRun({
      status: "waiting",
      upcoming: null,
      stop: { kind: "answer", answer: "maybe" },
    }),
    seq: 4,
    taskId: TASK_ID,
  });
  host.rerunStep.mockResolvedValue({ target: null });
  renderStrip({ kind: "step", runId: "run-1", seq: 4 });

  const banner = await screen.findByRole("status");
  expect(banner).toHaveTextContent(
    'Step 1 answered "maybe", which its next: does not list',
  );
  expect(
    screen.queryByRole("button", { name: /Next step/u }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Rerun the step" }));

  await vi.waitFor(() => {
    expect(host.rerunStep).toHaveBeenCalledExactlyOnceWith({
      runId: "run-1",
      seq: 4,
    });
  });
});

it("says a step gave no answer when it recorded none", async () => {
  host.run.mockResolvedValue(
    loopRun({ upcoming: null, stop: { kind: "answer", answer: null } }),
  );
  renderStrip();

  expect(await screen.findByRole("status")).toHaveTextContent(
    "Step 1 gave no answer",
  );
});

it("says a loop reached its max:, and goes round once more to the step it goes back to", async () => {
  host.run.mockResolvedValue(
    loopRun({
      status: "waiting",
      upcoming: null,
      stop: { kind: "limit", max: 3, target: "implement" },
    }),
  );
  host.oneMoreRound.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  const { router } = renderStrip();

  const banner = await screen.findByRole("status");
  expect(banner).toHaveTextContent(
    "Went back to implement 3 times, the most this flow allows",
  );
  fireEvent.click(screen.getByRole("button", { name: "One more round" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
  expect(host.oneMoreRound).toHaveBeenCalledExactlyOnceWith({
    runId: "run-1",
    seq: 4,
  });
});

it("says one more round could not start when the host refuses it", async () => {
  host.run.mockResolvedValue(
    loopRun({ stop: { kind: "limit", max: 1, target: "implement" } }),
  );
  host.oneMoreRound.mockRejectedValue(new Error("refused"));
  renderStrip();

  fireEvent.click(
    await screen.findByRole("button", { name: "One more round" }),
  );

  expect(
    await screen.findByText("One more round could not start."),
  ).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Went back to implement 1 time, the most this flow allows",
  );
});

it("offers Next step and Open flow graph, with their shortcuts, in its menu", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.next.mockResolvedValue(runAt({ stepIndex: 0 }));
  renderStrip();

  fireEvent.pointerDown(
    await screen.findByRole("button", { name: "Flow actions" }),
    { button: 0, ctrlKey: false },
  );

  expect(
    screen.getAllByRole("menuitem").map((item) => item.textContent),
  ).toEqual([
    "Next step: /implement⌥⌘↵",
    "Open flow graph⌥⌘G",
    "Pause flow",
    "Stop flow…",
  ]);

  fireEvent.click(screen.getByRole("menuitem", { name: /^Next step/u }));

  await vi.waitFor(() => {
    expect(host.next).toHaveBeenCalledExactlyOnceWith({
      sessionId: SESSION_ID,
      fromStep: 0,
    });
  });
});

it("offers only Open flow graph in its menu while the step is held", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, missing: ["pr_url"] }));
  renderStrip();

  fireEvent.pointerDown(
    await screen.findByRole("button", { name: "Flow actions" }),
    { button: 0, ctrlKey: false },
  );

  expect(
    screen.getAllByRole("menuitem").map((item) => item.textContent),
  ).toEqual(["Open flow graph⌥⌘G", "Pause flow", "Stop flow…"]);
});

it("moves the flow on with ⌥⌘↵ and opens the task's graph with ⌥⌘G", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.next.mockResolvedValue(runAt({ stepIndex: 0 }));
  const { router } = renderStrip();
  await screen.findByRole("button", { name: "Next step: /implement" });

  press("next-flow-step");

  await vi.waitFor(() => {
    expect(host.next).toHaveBeenCalledExactlyOnceWith({
      sessionId: SESSION_ID,
      fromStep: 0,
    });
  });

  press("toggle-flow-graph");

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/tasks/${TASK_ID}`);
  });
  expect(router.state.location.search).toMatchObject({ graph: true });
});

it("leaves ⌥⌘↵ alone on a step's screen that offers no Next step", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, missing: ["pr_url"] }));
  renderStrip();
  await screen.findByRole("region", { name: "Flow" });

  press("next-flow-step");

  expect(host.next).not.toHaveBeenCalled();
});

function suspendedRun(suspension: FlowRun["suspension"]): FlowRun {
  const run = runAt({ stepIndex: 1 });
  return {
    ...run,
    status: "suspended",
    steps: run.steps.map((step, index) =>
      index === 1
        ? {
            kind: "ask",
            id: "ask",
            question: "Open the PR as a draft?",
            transition: "goes-on",
            status: "suspended",
            round: 0,
          }
        : step,
    ),
    suspension,
  };
}

function renderSuspended(suspension: FlowRun["suspension"]) {
  host.runStep.mockResolvedValue({
    run: suspendedRun(suspension),
    seq: 1,
    taskId: TASK_ID,
  });
  return renderStrip({ kind: "step", runId: "run-1", seq: 1 });
}

it("asks the question of a suspended step under the strip, and answers it with a button its next: names and the fields filled", async () => {
  host.answerStep.mockResolvedValue({ handled: true });
  renderSuspended({
    kind: "ask",
    question: "Open the PR as a draft?",
    fields: [
      {
        name: "note",
        type: "text",
        label: "Note for open-pr",
        required: false,
        options: [],
      },
    ],
    buttons: ["Open as draft", "End the run"],
    continues: false,
    notify: null,
  });

  const form = await screen.findByRole("form", { name: "Answer the step" });
  expect(form).not.toHaveTextContent("Suspended");
  expect(form).toHaveTextContent("Open the PR as a draft?");
  const note = screen.getByLabelText("Note for open-pr (optional)");
  fireEvent.change(note, { target: { value: " ship it " } });
  fireEvent.click(screen.getByRole("button", { name: "Open as draft" }));

  await vi.waitFor(() => {
    expect(host.answerStep).toHaveBeenCalledExactlyOnceWith({
      runId: "run-1",
      seq: 1,
      answer: "Open as draft",
      fields: { note: "ship it" },
    });
  });
});

it("keeps the answer buttons off until every required field is filled, and shows a lone ok as Continue", async () => {
  host.answerStep.mockResolvedValue({ handled: false });
  renderSuspended({
    kind: "ask",
    question: "Which scope?",
    fields: [
      {
        name: "scope",
        type: "text",
        label: null,
        required: true,
        options: [],
      },
    ],
    buttons: ["ok"],
    continues: true,
    notify: null,
  });

  const send = await screen.findByRole("button", { name: "Continue" });
  const scope = screen.getByLabelText("scope *");
  expect(scope).toBeRequired();
  expect(send).toHaveAttribute("aria-disabled", "true");
  expect(send).toHaveAccessibleDescription("Fill in scope first.");
  fireEvent.click(send);
  expect(host.answerStep).not.toHaveBeenCalled();
  fireEvent.change(scope, {
    target: { value: "auth" },
  });
  fireEvent.click(send);

  expect(
    await screen.findByText("The answer could not be sent."),
  ).toBeInTheDocument();
  expect(host.answerStep).toHaveBeenCalledWith(
    expect.objectContaining({ answer: "ok", fields: { scope: "auth" } }),
  );
});

it("sends the lone answer of a question of several fields with Enter, once", async () => {
  host.answerStep.mockResolvedValue({ handled: true });
  const field = {
    type: "text" as const,
    label: null,
    required: true,
    options: [],
  };
  renderSuspended({
    kind: "ask",
    question: "Which scope?",
    fields: [
      { ...field, name: "scope" },
      { ...field, name: "reason" },
    ],
    buttons: ["ok"],
    continues: true,
    notify: null,
  });
  const user = userEvent.setup();

  await user.type(await screen.findByLabelText("scope *"), "auth{Enter}");
  expect(host.answerStep).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("reason *"), "audit{Enter}");

  await vi.waitFor(() => {
    expect(host.answerStep).toHaveBeenCalledExactlyOnceWith({
      runId: "run-1",
      seq: 1,
      answer: "ok",
      fields: { scope: "auth", reason: "audit" },
    });
  });
});

it("shows what a step waiting for approval will send, and follows it to its session once approved", async () => {
  host.approveStep.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  const { router } = renderSuspended({
    kind: "approval",
    payload: "./scripts/open-pr.sh\n\nreview.reviewer: Nora",
    notify: null,
  });

  const group = await screen.findByRole("group", { name: "Approve the step" });
  expect(group).toHaveTextContent("Run this step?");
  expect(
    within(group).getByRole("region", { name: "What runs" }),
  ).toHaveTextContent("./scripts/open-pr.sh\n\nreview.reviewer: Nora", {
    normalizeWhitespace: false,
  });
  expect(
    within(group)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["Reject", "Approve"]);
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
  expect(host.approveStep).toHaveBeenCalledExactlyOnceWith({
    runId: "run-1",
    seq: 1,
  });
});

it("rejects a step waiting for approval, and says so when the step no longer waits", async () => {
  host.rejectStep.mockResolvedValue({ handled: false });
  renderSuspended({
    kind: "approval",
    payload: "./scripts/deploy.sh",
    notify: null,
  });

  fireEvent.click(await screen.findByRole("button", { name: "Reject" }));

  expect(
    await screen.findByText("The step could not be rejected."),
  ).toBeInTheDocument();
  expect(host.rejectStep).toHaveBeenCalledExactlyOnceWith({
    runId: "run-1",
    seq: 1,
  });
});

const CHOICE = {
  kind: "choice",
  question: "Which one ships?",
  variants: [
    {
      agent: "claude",
      label: "careful",
      kind: "skill",
      flow: null,
      stepCount: null,
      durationMs: 720_000,
      rank: 1,
      score: 0.82,
      why: ["Smallest diff"],
      dir: null,
      ruledOut: null,
    },
    {
      agent: "claude",
      label: "fast",
      kind: "skill",
      flow: null,
      stepCount: null,
      durationMs: null,
      rank: 2,
      score: 0.4,
      why: [],
      dir: null,
      ruledOut: null,
    },
  ],
  suggested: "careful",
  reasons: ["Both pass the tests."],
  variantStep: false,
  notify: { script: "scripts/ask-slack.sh", failed: false },
} as const satisfies FlowRun["suspension"];

function choiceRun(suspension: FlowRun["suspension"]): FlowRun {
  const run = suspendedRun(suspension);
  return {
    ...run,
    steps: run.steps.map((step, index) =>
      index === 1
        ? {
            kind: "choose",
            id: "pick",
            question: "Which one ships?",
            variants: "try",
            transition: "goes-on",
            status: "suspended",
            round: 0,
          }
        : step,
    ),
  };
}

it("lists the variants of a choose: step in the judge's order, the suggested one preselected, and keeps the one picked", async () => {
  host.answerStep.mockResolvedValue({ handled: true });
  host.runStep.mockResolvedValue({
    run: choiceRun(CHOICE),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const card = await screen.findByRole("group", { name: "Choose a variant" });
  expect(card).toHaveTextContent("Which one ships?");
  expect(card).toHaveTextContent("Step pick of /ship");
  const rows = within(card).getAllByRole("radio");
  expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
    "careful",
    "fast",
  ]);
  expect(rows[0]).toBeChecked();
  expect(card).toHaveTextContent("#1 careful");
  expect(card).toHaveTextContent("Claude · 12m");
  expect(card).toHaveTextContent("suggested");
  expect(card).toHaveTextContent("0.82");
  expect(card).toHaveTextContent("Smallest diff");
  expect(card).toHaveTextContent("Both pass the tests.");
  expect(card).not.toHaveTextContent("Keeping one applies");
  expect(card).toHaveTextContent(
    "Also asked through scripts/ask-slack.sh: the first answer wins.",
  );
  fireEvent.click(within(card).getByRole("radio", { name: "fast" }));
  fireEvent.click(within(card).getByRole("button", { name: "Keep fast" }));

  await vi.waitFor(() => {
    expect(host.answerStep).toHaveBeenCalledExactlyOnceWith({
      runId: "run-1",
      seq: 1,
      answer: "fast",
      fields: {},
    });
  });
});

it("says that keeping a variant played from the same start applies it, and what starts next with it", async () => {
  host.runStep.mockResolvedValue({
    run: choiceRun({ ...CHOICE, variantStep: true }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const card = await screen.findByRole("group", { name: "Choose a variant" });
  expect(card).toHaveTextContent(
    "Keeping one applies its changes to the worktree, then /review starts with the winner and this ranking.",
  );
});

it("names the agent that played each skill variant of a choose: step, and none for a script variant", async () => {
  const [careful, fast] = CHOICE.variants;
  host.runStep.mockResolvedValue({
    run: choiceRun({
      ...CHOICE,
      variants: [
        { ...careful, agent: "codex" },
        { ...fast, kind: "script", agent: null, durationMs: 180_000 },
      ],
    }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const card = await screen.findByRole("group", { name: "Choose a variant" });
  expect(card).toHaveTextContent("Codex · 12m");
  expect(card).toHaveTextContent("Script · 3m");
});

it("names the sub-flow and its step count of each flow variant of a choose: step, and no agent", async () => {
  const [careful, fast] = CHOICE.variants;
  host.runStep.mockResolvedValue({
    run: choiceRun({
      ...CHOICE,
      variants: [
        {
          ...careful,
          kind: "flow",
          agent: null,
          flow: "ship-careful",
          stepCount: 4,
          durationMs: 1_140_000,
        },
        { ...fast, kind: "flow", agent: null, flow: "ship-fast" },
      ],
    }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const card = await screen.findByRole("group", { name: "Choose a variant" });
  expect(card).toHaveTextContent("flow /ship-careful · 4 steps · 19m");
  expect(card).toHaveTextContent("flow /ship-fast");
  expect(card).not.toHaveTextContent("Claude");
});

it("preselects no variant of a choose: step without a suggest:, so Keep waits for a pick", async () => {
  host.runStep.mockResolvedValue({
    run: choiceRun({ ...CHOICE, suggested: null, notify: null }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const card = await screen.findByRole("group", { name: "Choose a variant" });
  for (const row of within(card).getAllByRole("radio")) {
    expect(row).not.toBeChecked();
  }
  expect(within(card).getByRole("button", { name: "Keep" })).toBeDisabled();
  expect(card).not.toHaveTextContent("suggested");
});

it("says when the notify script of a choice failed, and ends the run from the card once confirmed", async () => {
  host.stopRun.mockResolvedValue({ handled: true });
  host.runStep.mockResolvedValue({
    run: choiceRun({
      ...CHOICE,
      notify: { script: "scripts/ask-slack.sh", failed: true },
    }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const card = await screen.findByRole("group", { name: "Choose a variant" });
  expect(card).toHaveTextContent("Notify failed: scripts/ask-slack.sh");
  fireEvent.click(within(card).getByRole("button", { name: "End the run" }));
  const dialog = await screen.findByRole("dialog", { name: "Stop /ship?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Stop flow" }));

  await vi.waitFor(() => {
    expect(host.stopRun).toHaveBeenCalledExactlyOnceWith({ runId: "run-1" });
  });
});

const ANSWERED_IN_APP = {
  kind: "person",
  by: null,
  via: null,
  note: null,
  script: null,
  at: "2026-12-19T10:00:00.000Z",
} as const;

const LEFT_DIR = ".verdikt/runs/ship-1/try";

function variantsKept(kept: boolean): TaskRun {
  const variants = ["careful", "terse"].map((label, at) => ({
    rank: at + 1,
    label,
    skill: "implement",
    model: null,
    status: "success" as const,
    kept: kept ? (at === 0 ? ("kept" as const) : ("not-kept" as const)) : null,
    seq: at,
    failure: null,
    budget: null,
    budgetReached: false,
    worktree: null,
    dir: `${LEFT_DIR}/${label}`,
    documents: null,
  }));
  return {
    taskId: TASK_ID,
    runId: "run-1",
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "success",
    stop: null,
    paused: false,
    stepIndex: 2,
    stepCount: 2,
    outputs: [],
    agent: "claude",
    steps: variants.map(({ label }, seq) => ({
      ...PLAYED,
      seq,
      stepId: "try",
      status: "success",
      variants,
      item: { index: seq, count: 2, label },
      target: { kind: "session", sessionId: seq === 0 ? NEXT_ID : SESSION_ID },
      sub: null,
    })),
  };
}

it("says over the conversation of a variant that was not kept which one the worktree holds, with its changes and its documents", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.taskRuns.mockResolvedValue({ runs: [variantsKept(true)] });
  host.variantStep.mockResolvedValue({
    fromStart: true,
    variants: [
      {
        slug: "terse",
        added: 1,
        removed: 1,
        files: [{ path: "src/a.ts", change: "M", added: 1, removed: 1 }],
        artifacts: [
          {
            name: "plan.md",
            path: `${LEFT_DIR}/terse/plan.md`,
            bytes: 10,
            at: "2026-12-20T08:00:00.000Z",
          },
        ],
      },
    ],
    documents: [],
  });
  const { router } = renderStrip();

  const banner = await screen.findByRole("region", {
    name: "Variant not kept",
  });
  expect(banner).toHaveTextContent(
    "terse was not kept The worktree holds careful’s version.",
  );
  expect(
    await within(banner).findByRole("button", { name: /plan\.md/u }),
  ).toBeVisible();
  fireEvent.click(
    within(banner).getByRole("button", { name: /^Changes of terse/u }),
  );
  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      tabs: [`${LEFT_DIR}/terse/`],
    });
  });
});

it.each([
  ["the variant that was kept", true, NEXT_ID],
  ["a variant while nothing is chosen", false, SESSION_ID],
])("says nothing over the conversation of %s", async (_, kept, sessionId) => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.taskRuns.mockResolvedValue({ runs: [variantsKept(kept)] });
  renderStrip({ kind: "session", sessionId });

  await screen.findByRole("region", { name: "Flow" });
  await vi.waitFor(() => {
    expect(host.taskRuns).toHaveBeenCalled();
  });
  expect(
    screen.queryByRole("region", { name: "Variant not kept" }),
  ).not.toBeInTheDocument();
});

it("leaves the answer of an ask and of a choice to the page of the step", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...suspendedRun(null),
      status: "running",
      answer: { ...ANSWERED_IN_APP, choice: "draft" },
    },
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  await screen.findByLabelText("Flow");
  expect(screen.queryByLabelText("Answered")).not.toBeInTheDocument();
});

it("says a step waiting for approval was rejected, rather than that a variant was kept", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...runAt({ stepIndex: 1 }),
      answer: { ...ANSWERED_IN_APP, choice: "rejected" },
    },
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  expect(await screen.findByLabelText("Answered")).toHaveTextContent(
    "Rejected",
  );
});

it("shows the place of a suspended last step instead of Done, since the run has not ended", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...suspendedRun({
        kind: "approval",
        payload: "./scripts/deploy.sh",
        notify: null,
      }),
      done: true,
    },
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const strip = await screen.findByRole("region", { name: "Flow" });
  await expect.poll(() => strip.textContent).toContain("Step 2 of 3");
  expect(strip).not.toHaveTextContent("Done");
});

function heldScriptRun(over: Partial<FlowRun>): FlowRun {
  const run = scriptRun(null);
  return {
    ...run,
    status: "waiting",
    steps: run.steps.map((step, index) => ({
      ...step,
      status:
        (
          [
            "success",
            over.status === "interrupted" ? "interrupted" : "failed",
            null,
          ] as const
        )[index] ?? null,
    })),
    upcoming: null,
    ...over,
  };
}

async function openFlowActions(): Promise<void> {
  const trigger = await screen.findByRole("button", { name: "Flow actions" });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
}

it("says beside Retry why an agent could not play its step", async () => {
  const why = "Grok goes on from a conversation only in a folder you trust.";
  const run = loopRun({ status: "waiting", stop: { kind: "failed" } });
  host.runStep.mockResolvedValue({ run, seq: run.seq, taskId: TASK_ID });
  host.stepsOfRun.mockResolvedValue({
    ...RESEARCH_ROUNDS,
    steps: RESEARCH_ROUNDS.steps.map((step) => ({
      ...step,
      stepRuns: step.stepRuns.map((stepRun) =>
        stepRun.seq === run.seq
          ? { ...stepRun, status: "failed", keepFailure: why }
          : stepRun,
      ),
    })),
  });
  renderStrip({ kind: "step", runId: "run-1", seq: run.seq });

  await vi.waitFor(() => {
    expect(screen.getByRole("alert")).toHaveTextContent(why);
  });
  expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
});

it("stops the flow on a failed step, retries it, or skips it to the step below", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({ stop: { kind: "failed" } }),
    seq: 1,
    taskId: TASK_ID,
  });
  host.rerunStep.mockResolvedValue({ target: null });
  host.skipStep.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  const { router } = renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const banner = await screen.findByRole("alert");
  expect(banner).toHaveTextContent("Step 2 failed");
  expect(banner).not.toHaveTextContent("may already have acted");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await vi.waitFor(() => {
    expect(host.rerunStep).toHaveBeenCalledExactlyOnceWith({
      runId: "run-1",
      seq: 1,
    });
  });
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
  expect(host.skipStep).toHaveBeenCalledExactlyOnceWith({
    runId: "run-1",
    seq: 1,
    to: null,
  });
});

it("asks where the flow goes when what follows a skipped step depends on its answer", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({
      stop: { kind: "failed" },
      skipTo: [
        { to: "fix", does: "/fix", stepIndex: 2, answers: ["failed"] },
        { to: "end", does: null, stepIndex: null, answers: ["ok"] },
      ],
    }),
    seq: 1,
    taskId: TASK_ID,
  });
  host.skipStep.mockResolvedValue({ target: null });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  fireEvent.click(await screen.findByRole("button", { name: "Skip" }));

  expect(
    await screen.findByText("Skip step 2. Where does the flow go next?"),
  ).toBeVisible();
  expect(host.skipStep).not.toHaveBeenCalled();
  expect(
    screen.getByRole("button", { name: "ok → End the run" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "failed → fix" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Step 2 failed");
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  fireEvent.keyDown(
    await screen.findByRole("button", { name: "failed → fix" }),
    {
      key: "Escape",
    },
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Step 2 failed");
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  fireEvent.click(await screen.findByRole("button", { name: "failed → fix" }));

  await vi.waitFor(() => {
    expect(host.skipStep).toHaveBeenCalledExactlyOnceWith({
      runId: "run-1",
      seq: 1,
      to: "fix",
    });
  });
});

it.each([
  [
    "another variant follows it",
    { next: { kind: "step" as const, runId: "run-1", seq: 2 }, upcoming: 2 },
  ],
  ["its step is the last of the flow", { done: true }],
  ["it is the last variant", {}],
])(
  "keeps only the place of the step on a variant that ended while the others were cut, when %s",
  async (_, change) => {
    host.runStep.mockResolvedValue({
      run: heldScriptRun({ status: "interrupted", skipTo: null, ...change }),
      seq: 1,
      taskId: TASK_ID,
    });
    renderStrip({ kind: "step", runId: "run-1", seq: 1 });

    expect(await screen.findByText("Step 2 of 3")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const strip = screen.getByRole("region", { name: "Flow" });
    expect(strip).not.toHaveTextContent(/Goes on by itself|Done|Open step/u);
  },
);

it("offers Continue first on an interrupted agent step, which goes on in its own session", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({ status: "interrupted", continues: true }),
    seq: 1,
    taskId: TASK_ID,
  });
  host.continueStep.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  const { router } = renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  await screen.findByRole("alert");
  expect(
    screen
      .getAllByRole("button")
      .map(({ textContent }) => textContent)
      .filter((text) => ["Continue", "Retry", "Skip"].includes(text)),
  ).toEqual(["Continue", "Retry", "Skip"]);
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
  expect(host.continueStep).toHaveBeenCalledExactlyOnceWith({
    runId: "run-1",
    seq: 1,
  });
});

it("keeps the place of a failed last step, with no Done, while its run waits for Retry or Skip", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({ stop: { kind: "failed" }, done: true }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const strip = await screen.findByRole("region", { name: "Flow" });
  await expect.poll(() => strip.textContent).toContain("Step 2 of 3");
  expect(strip).not.toHaveTextContent("Goes on by itself");
  expect(strip).not.toHaveTextContent("Done");
});

it("warns that an interrupted script step may already have acted before it is retried", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({ status: "interrupted" }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const banner = await screen.findByRole("alert");
  expect(banner).toHaveTextContent("Step 2 was stopped");
  await expect
    .poll(() => banner.textContent)
    .toContain("This step may already have acted.");
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Skip" })).toBeInTheDocument();
});

it("does not say that an interrupted script step may have acted when its script never ran", async () => {
  host.step.mockResolvedValue(null);
  host.runStep.mockResolvedValue({
    run: heldScriptRun({ status: "interrupted" }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const banner = await screen.findByRole("alert");
  await vi.waitFor(() => {
    expect(host.step).toHaveBeenCalled();
  });
  expect(banner).toHaveTextContent("Step 2 was stopped");
  expect(banner).not.toHaveTextContent("may already have acted");
});

it.each([
  { startedAt: "2026-12-18T10:00:00.000Z", said: true },
  { startedAt: null, said: false },
])(
  "says that an interrupted tool step may have acted only when its tool started: $said",
  async ({ startedAt, said }) => {
    const held = heldScriptRun({ status: "interrupted" });
    host.taskCalls.mockResolvedValue({
      calls: [
        toolCall({
          name: "stats",
          startedAt,
          caller: {
            kind: "flow",
            taskId: TASK_ID,
            runId: "run-1",
            stepSeq: 1,
            attempt: 0,
            flow: "ship",
          },
        }),
      ],
    });
    host.runStep.mockResolvedValue({
      run: {
        ...held,
        steps: held.steps.map((step) =>
          step.kind === "script"
            ? {
                kind: "tool",
                id: step.id,
                tool: "stats",
                with: null,
                arguments: null,
                confirm: false,
                transition: "goes-on",
                outputs: {},
                status: step.status,
                round: 0,
              }
            : step,
        ),
      },
      seq: 1,
      taskId: TASK_ID,
    });
    renderStrip({ kind: "step", runId: "run-1", seq: 1 });

    const banner = await screen.findByRole("alert");
    await vi.waitFor(() => {
      expect(host.taskCalls).toHaveBeenCalled();
    });
    await expect
      .poll(() => banner.textContent.includes("may already have acted"))
      .toBe(said);
    expect(screen.getByText("Log")).toBeInTheDocument();
  },
);

it("says which variants Retry runs again on an interrupted variant that others stand beside", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({
      status: "interrupted",
      reruns: ["bad", "left", "right"],
    }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const banner = await screen.findByRole("alert");
  await expect
    .poll(() => banner.textContent)
    .toContain(
      "This step may already have acted. Retry runs bad, left and right again.",
    );
  expect(screen.getByText(/Retry runs bad/u)).not.toHaveClass("hidden");
});

it("says on a failed variant, which has no Retry of its own, that Retry on an interrupted one runs it again", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({
      status: "interrupted",
      skipTo: null,
      reruns: ["bad", "left", "right"],
    }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  expect(
    await screen.findByText(
      "This variant failed. Retry on an interrupted variant runs bad, left and right again.",
    ),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Retry" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Skip" }),
  ).not.toBeInTheDocument();
});

it.each<[string, Partial<FlowRun>]>([
  ["interrupted", { status: "interrupted" }],
  ["failed", { stop: { kind: "failed" } }],
])(
  "offers Retry and Leave out, never Skip, on an %s merge with a conflict to resolve",
  async (_, over) => {
    host.runStep.mockResolvedValue({
      run: heldScriptRun({
        ...over,
        conflict: { seq: 4, lane: "docs", leavable: true },
      }),
      seq: 5,
      taskId: TASK_ID,
    });
    host.leaveLaneOut.mockResolvedValue({ handled: true });
    renderStrip({ kind: "step", runId: "run-1", seq: 5 });

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(
      "The conflict of docs is still in the task's files",
    );
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Skip" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Leave docs out" }));

    await vi.waitFor(() => {
      expect(host.leaveLaneOut).toHaveBeenCalledExactlyOnceWith({
        runId: "run-1",
        seq: 4,
        lane: "docs",
      });
    });
  },
);

it("offers Continue beside Retry and Leave out on a resolve session cut off by a restart of the app", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({
      status: "interrupted",
      continues: true,
      skipTo: null,
      conflict: { seq: 4, lane: "docs", leavable: true },
    }),
    seq: 5,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 5 });

  const banner = await screen.findByRole("alert");
  expect(
    within(banner)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["Continue", "Retry", "Leave docs out"]);
});

it("offers only Retry while git failed to leave the part out", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({
      stop: { kind: "failed" },
      conflict: { seq: 4, lane: "docs", leavable: false },
    }),
    seq: 5,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 5 });

  const banner = await screen.findByRole("alert");
  expect(
    within(banner)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["Retry"]);
});

it("says the way out when the host refuses to skip a conflict", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({ stop: { kind: "failed" } }),
    seq: 1,
    taskId: TASK_ID,
  });
  host.skipStep.mockRejectedValue(new ORPCError("FLOW.STEP_IN_CONFLICT"));
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  fireEvent.click(await screen.findByRole("button", { name: "Skip" }));

  expect(
    await screen.findByText("This merge still has a conflict to resolve"),
  ).toBeVisible();
});

it("says which skipped step a step needs the outputs of, and offers only to skip it too", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({ stop: { kind: "needs", steps: ["tests"] } }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const banner = await screen.findByRole("status");
  expect(banner).toHaveTextContent(
    "Step 2 needs the outputs of tests, which did not run",
  );
  expect(screen.getByRole("button", { name: "Skip" })).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Retry" }),
  ).not.toBeInTheDocument();
});

it("keeps Retry and Skip on a step that failed while its flow was pausing, and offers no Pause", async () => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({ stop: { kind: "failed" }, paused: true }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  const banner = await screen.findByRole("alert");
  expect(banner).toHaveTextContent("Step 2 failed");
  expect(screen.getByRole("button", { name: "Skip" })).toBeVisible();
  await openFlowActions();
  expect(
    await screen.findByRole("menuitem", { name: "Resume flow" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("menuitem", { name: "Pause flow" }),
  ).not.toBeInTheDocument();
});

it.each<[string, Partial<FlowRun>]>([
  ["at its limit", { stop: { kind: "limit", max: 1, target: "implement" } }],
  ["on a missing output", { stop: null, missing: ["pr_url"] }],
])("says a flow paused %s is paused", async (_, over) => {
  host.runStep.mockResolvedValue({
    run: heldScriptRun({ ...over, paused: true }),
    seq: 1,
    taskId: TASK_ID,
  });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  expect(await screen.findByText("The flow is paused")).toBeVisible();
  expect(screen.getByRole("button", { name: "Resume" })).toBeVisible();
});

it("pauses the flow from its menu, then says it is paused and resumes it", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.pauseRun.mockResolvedValue({ handled: true });
  const { queryClient } = renderStrip();

  await openFlowActions();
  fireEvent.click(screen.getByRole("menuitem", { name: "Pause flow" }));
  await vi.waitFor(() => {
    expect(host.pauseRun).toHaveBeenCalledExactlyOnceWith({ runId: "run-1" });
  });

  host.run.mockResolvedValue({
    ...runAt({ stepIndex: 0 }),
    status: "waiting",
    paused: true,
    stop: { kind: "paused" },
  });
  host.resumeRun.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  await queryClient.invalidateQueries();
  const banner = await screen.findByRole("status");
  await expect.poll(() => banner.textContent).toContain("The flow is paused");
  await openFlowActions();
  expect(
    screen.getAllByRole("menuitem").map((item) => item.textContent),
  ).toEqual(["Open flow graph⌥⌘G", "Resume flow", "Stop flow…"]);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Resume" }));
  await vi.waitFor(() => {
    expect(host.resumeRun).toHaveBeenCalledExactlyOnceWith({ runId: "run-1" });
  });
});

it("shows the flow paused as soon as Pause is picked, before the host answers, and takes it back on a refusal", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  const answer = Promise.withResolvers<{ handled: boolean }>();
  host.pauseRun.mockReturnValue(answer.promise);
  renderStrip();
  await openFlowActions();

  fireEvent.click(screen.getByRole("menuitem", { name: "Pause flow" }));

  expect(
    await screen.findByText("The flow pauses before its next step"),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Resume" })).toBeDisabled();
  await act(async () => {
    answer.resolve({ handled: false });
    await answer.promise;
  });
  await vi.waitFor(() => {
    expect(
      screen.queryByText("The flow pauses before its next step"),
    ).not.toBeInTheDocument();
  });
});

it("shows Resume under way when it was picked in the menu", async () => {
  host.run.mockResolvedValue({
    ...runAt({ stepIndex: 0 }),
    status: "waiting",
    paused: true,
    stop: { kind: "paused" },
  });
  host.resumeRun.mockReturnValue(new Promise(() => undefined));
  renderStrip();
  await openFlowActions();

  fireEvent.click(screen.getByRole("menuitem", { name: "Resume flow" }));

  await vi.waitFor(() => {
    expect(
      screen.getByRole("button", { name: "Resume", hidden: true }),
    ).toHaveAttribute("aria-busy", "true");
  });
});

function awaitingApproval(runId: string): FlowRun {
  return {
    ...runAt({ stepIndex: 0 }),
    runId,
    status: "suspended",
    suspension: { kind: "approval", payload: "echo hi", notify: null },
  };
}

it("leaves the approval of a run free while the approval of another one waits for the host", async () => {
  host.run.mockResolvedValue(awaitingApproval("run-1"));
  host.approveStep.mockReturnValue(new Promise(() => undefined));
  const { queryClient } = renderStrip();
  const approve = await screen.findByRole("button", { name: "Approve" });
  fireEvent.click(approve);
  await vi.waitFor(() => {
    expect(approve).toBeDisabled();
  });

  host.run.mockResolvedValue(awaitingApproval("run-2"));
  await queryClient.invalidateQueries();

  await vi.waitFor(() => {
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
  });
});

const LANES_CLOSED =
  "The lane worktrees are deleted; their uncommitted work is kept until the task is archived.";

it("says in the stop dialog that what runs is stopped, and nothing of lanes when the run has none", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  renderStrip();

  await openFlowActions();
  fireEvent.click(screen.getByRole("menuitem", { name: "Stop flow…" }));

  const dialog = await screen.findByRole("dialog", { name: "Stop /ship?" });
  expect(dialog).toHaveTextContent(
    "the session or script that runs is stopped",
  );
  expect(dialog).not.toHaveTextContent(LANES_CLOSED);
});

it("says in the stop dialog that the lane worktrees go when the run has some", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        agent: "claude",
        taskId: TASK_ID,
        runId: "run-1",
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "running",
        stop: null,
        paused: false,
        stepIndex: 1,
        stepCount: 3,
        steps: [
          {
            seq: 1,
            stepId: "try",
            round: 0,
            looped: false,
            earlierSessionIds: [],
            status: "running",
            target: { kind: "step", runId: "run-1", seq: 1 },
            item: null,
            kept: false,
            variants: null,
            keepFailure: null,
            lane: { worktree: "try-careful", port: null },
            workspace: "own",
            merge: null,
            join: null,
            resolving: null,
            agent: null,
            workflow: null,
            sub: null,
          },
        ],
        outputs: [],
      },
    ],
  });
  renderStrip();

  await openFlowActions();
  fireEvent.click(screen.getByRole("menuitem", { name: "Stop flow…" }));

  expect(await screen.findByRole("dialog")).toHaveTextContent(LANES_CLOSED);
});

it("stops the flow once its dialog is confirmed", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.stopRun.mockResolvedValue({ handled: true });
  renderStrip();

  await openFlowActions();
  fireEvent.click(screen.getByRole("menuitem", { name: "Stop flow…" }));
  const dialog = await screen.findByRole("dialog", { name: "Stop /ship?" });
  expect(host.stopRun).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Stop flow" }));

  await vi.waitFor(() => {
    expect(host.stopRun).toHaveBeenCalledExactlyOnceWith({ runId: "run-1" });
  });
  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it("restarts the run from a step it played, with that step's input changed", async () => {
  const played = runAt({ stepIndex: 1 });
  host.run.mockResolvedValue({
    ...played,
    status: "waiting",
    steps: played.steps.map((step, index) => ({
      ...step,
      args: index === 0 ? "the bug" : null,
      status: (["success", "success", null] as const)[index] ?? null,
    })),
  });
  host.restartRun.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  const { router } = renderStrip();

  await openFlowActions();
  const submenu = screen.getByRole("menuitem", { name: "Restart from step…" });
  fireEvent.keyDown(submenu, { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "1. research" }));

  const dialog = await screen.findByRole("dialog", {
    name: "Restart /ship from research?",
  });
  expect(dialog).toHaveTextContent(
    "Steps 1 to 3 run again, with the flow as it was when the run started.",
  );
  expect(dialog).toHaveTextContent("Scripts run for real again.");
  expect(
    within(dialog)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([
    "1researchnew session, round 2",
    "2implementran before · its results stay as an old round",
    "3reviewnot run yet",
  ]);
  const input = within(dialog).getByLabelText("Input of research");
  expect(input).toHaveValue("the bug");
  fireEvent.change(input, { target: { value: "the other bug" } });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Restart from research" }),
  );

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
  expect(host.restartRun).toHaveBeenCalledExactlyOnceWith({
    runId: "run-1",
    index: 0,
    args: "the other bug",
  });
});

it("stays where the user went while the run restarted", async () => {
  const played = runAt({ stepIndex: 1 });
  host.run.mockResolvedValue({
    ...played,
    status: "waiting",
    steps: played.steps.map((step, index) => ({
      ...step,
      status: (["success", "success", null] as const)[index] ?? null,
    })),
  });
  const answer = Promise.withResolvers<{ target: StepTarget }>();
  host.restartRun.mockReturnValue(answer.promise);
  const { router } = renderStrip();
  await openFlowActions();
  fireEvent.keyDown(
    screen.getByRole("menuitem", { name: "Restart from step…" }),
    { key: "ArrowRight" },
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: "1. research" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Restart from research" }),
  );
  await vi.waitFor(() => {
    expect(host.restartRun).toHaveBeenCalledOnce();
  });
  await act(() => router.navigate({ to: "/" }));

  await act(async () => {
    answer.resolve({ target: { kind: "session", sessionId: NEXT_ID } });
    await answer.promise;
  });

  expect(router.state.location.pathname).toBe("/");
});

it("offers no restart and no new run on a child run that is over, whose main flow alone plays it again", async () => {
  const parent = {
    runId: "run-parent",
    seq: 3,
    flowName: "ship-compare",
    stepId: "final",
    stepIndex: 3,
    stepCount: 4,
  };
  host.run.mockResolvedValue({ ...overRun(), parent });
  renderStrip();

  await openFlowActions();

  expect(
    screen.getAllByRole("menuitem").map((item) => item.textContent),
  ).toEqual([expect.stringContaining("Open flow graph")]);
  expect(screen.queryByRole("separator")).not.toBeInTheDocument();
  expect(host.runAgainView).not.toHaveBeenCalled();
});

it("says to relaunch from the main flow when the child run ended before its restart was confirmed", async () => {
  const waiting = runAt({ stepIndex: 0 });
  host.run.mockResolvedValue({
    ...waiting,
    status: "waiting",
    steps: waiting.steps.map((step, index) => ({
      ...step,
      status: index === 0 ? "failed" : null,
    })),
    stop: { kind: "failed" },
    parent: {
      runId: "run-parent",
      seq: 3,
      flowName: "ship-compare",
      stepId: "final",
      stepIndex: 3,
      stepCount: 4,
    },
  });
  host.restartRun.mockRejectedValue(new ORPCError("FLOW.CHILD_RUN_OVER"));
  renderStrip();

  await openFlowActions();
  fireEvent.keyDown(
    screen.getByRole("menuitem", { name: "Restart from step…" }),
    { key: "ArrowRight" },
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: "1. research" }));
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "Restart from research",
    }),
  );

  expect(
    await screen.findByText(/Relaunch it from the main flow/u),
  ).toBeInTheDocument();
});

const AGAIN: RunAgainView = {
  runId: "run-1",
  taskId: "t1",
  flowId: "project:/code:ship",
  flowName: "ship",
  number: 2,
  from: "base",
  level: "project",
  source: { kind: "base", ref: "origin/main", commit: "a1b2c3d4e5" },
  commitBefore: "a1b2c3d",
  commitAfter: "a1b2c3d",
  refused: null,
  rows: [
    { stepId: "research", kept: true, reason: "unchanged" },
    { stepId: "implement", kept: false, reason: "changed" },
    { stepId: "review", kept: false, reason: "after" },
  ],
  flowGone: false,
  unchanged: false,
  changed: true,
  ...SAME_LABELS,
  inWorktree: false,
  code: null,
  ab: null,
};

const MODIFIED: RunAgainView = {
  ...AGAIN,
  from: "worktree",
  source: { kind: "worktree" },
  commitAfter: null,
  inWorktree: true,
};

const SCRIPT_RAN: StepScriptRun = {
  id: "script-run-1",
  runId: "run-1",
  seq: 1,
  attempt: 0,
  script: "lint",
  status: "failed",
  starting: false,
  ending: null,
  exitCode: null,
  signal: null,
  pathSeen: null,
  missingCommand: null,
  log: { lines: [], dropped: 0, next: 0 },
  diff: null,
  startedAt: "2026-07-14T08:00:00.000Z",
  endedAt: null,
  worktree: null,
  port: null,
};

function overRun(): FlowRun {
  return { ...runAt({ stepIndex: 2 }), status: "success" };
}

function listsOverRun(): void {
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        agent: "claude",
        taskId: TASK_ID,
        runId: "run-1",
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "success",
        stop: null,
        paused: false,
        stepIndex: 2,
        stepCount: 3,
        steps: [],
        outputs: [],
      },
    ],
  });
}

function listsRunWithChild(over: Partial<SubFlowRun>): void {
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        agent: "claude",
        taskId: TASK_ID,
        runId: "run-1",
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "running",
        stop: null,
        paused: false,
        stepIndex: 1,
        stepCount: 3,
        steps: [
          {
            ...PLAYED,
            seq: 1,
            stepId: "final",
            target: { kind: "step", runId: "run-1", seq: 1 },
            sub: {
              runId: "child",
              flowName: "final",
              status: "waiting",
              stop: null,
              paused: false,
              stepIndex: 0,
              stepCount: 1,
              steps: [
                {
                  ...PLAYED,
                  seq: 0,
                  stepId: "tell",
                  status: "success",
                  target: { kind: "step", runId: "child", seq: 0 },
                },
              ],
              ...over,
            },
          },
        ],
        outputs: [],
      },
    ],
  });
}

it("says on the other steps of the run that its sub-flow is paused, and resumes the sub-flow", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.resumeRun.mockResolvedValue({ target: null });
  listsRunWithChild({ stop: { kind: "paused" }, paused: true });
  renderStrip();

  expect(
    await screen.findByText("The sub-flow /final is paused"),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Resume" }));

  await vi.waitFor(() => {
    expect(host.resumeRun).toHaveBeenCalledExactlyOnceWith({ runId: "child" });
  });
});

it("says in the steps of the run what the sub-flow of a step waits for", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.stepsOfRun.mockResolvedValue({
    startedAt: "2026-12-18T10:00:00.000Z",
    source: null,
    inputs: [],
    steps: [
      {
        agent: null,
        id: "research",
        kind: "flow",
        does: "/final",
        next: [],
        status: "running",
        session: null,
        max: null,
        stepRuns: [
          {
            ...PLAYED,
            seq: 1,
            stepId: "research",
            target: { kind: "step", runId: "run-1", seq: 1 },
            attempts: [],
            outputs: [],
            answer: null,
            startedAt: "2026-12-18T10:00:00.000Z",
            endedAt: null,
          },
        ],
      },
    ],
  });
  listsRunWithChild({ stop: { kind: "paused" }, paused: true });
  renderStrip();

  const position = await screen.findByText(/Step 1 of 3/u);
  act(() => {
    position.focus();
  });
  const steps = await screen.findByRole("list", { name: "Steps of the run" });
  await vi.waitFor(() => {
    expect(steps).toHaveTextContent("1. /research: Sub-flow paused");
  });
});

it("says on the other steps of the run that its sub-flow waits for a decision, and links to the sub-step", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  listsRunWithChild({ status: "interrupted" });
  renderStrip();

  expect(
    await screen.findByText("The sub-flow /final waits for a decision"),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "Open sub-step" })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/runs/child/steps/0`,
  );
});

async function openMenu(): Promise<void> {
  fireEvent.pointerDown(
    await screen.findByRole("button", { name: "Flow actions" }),
    { button: 0, ctrlKey: false },
  );
}

it("offers to run again only once the run is over, and an A/B only when it has variants", async () => {
  host.run.mockResolvedValue(overRun());
  host.runAgainView.mockResolvedValue(MODIFIED);
  renderStrip();
  await openMenu();

  expect(
    await screen.findByRole("menuitem", {
      name: "Run again with the modified flow…",
    }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("menuitem", { name: "Run another A/B…" }),
  ).not.toBeInTheDocument();
});

it.each([
  [
    { changed: false, unchanged: true },
    "The flow has not changed since this run",
  ],
  [{ unchanged: true }, "This run ended before the steps that changed"],
])(
  "greys the run again with nothing to run, and says why",
  async (over, reason) => {
    host.run.mockResolvedValue(overRun());
    host.runAgainView.mockResolvedValue({ ...MODIFIED, ...over });
    renderStrip();
    await openMenu();

    const item = screen.getByRole("menuitem", {
      name: /^Run again with the modified flow/u,
    });
    expect(item).toHaveAttribute("aria-disabled", "true");
    expect(await within(item).findByText(reason)).toBeInTheDocument();
    fireEvent.click(item);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  },
);

it("keeps the run again clickable when the changed flow cannot launch, so its window says why", async () => {
  host.run.mockResolvedValue(overRun());
  listsOverRun();
  host.runAgainView.mockResolvedValue({
    ...MODIFIED,
    refused: "/ship cannot run: Line 2",
    rows: [],
  });
  renderStrip();
  await openMenu();
  fireEvent.click(
    await screen.findByRole("menuitem", {
      name: "Run again with the modified flow…",
    }),
  );

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("/ship cannot run: Line 2");
  expect(
    within(dialog).getByRole("button", { name: "Start run 2" }),
  ).toBeDisabled();
});

it("stays where the user went while the run again started", async () => {
  host.run.mockResolvedValue(overRun());
  listsOverRun();
  host.runAgainView.mockResolvedValue(MODIFIED);
  const started =
    Promise.withResolvers<Awaited<ReturnType<typeof host.runAgain>>>();
  host.runAgain.mockReturnValue(started.promise);
  const { router } = renderStrip();
  await openMenu();
  fireEvent.click(
    await screen.findByRole("menuitem", {
      name: "Run again with the modified flow…",
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Start run 2" }));
  await vi.waitFor(() => {
    expect(host.runAgain).toHaveBeenCalledOnce();
  });
  await act(() => router.navigate({ to: "/" }));

  await act(async () => {
    started.resolve({ target: { kind: "session", sessionId: NEXT_ID } });
    await started.promise;
  });

  expect(router.state.location.pathname).toBe("/");
});

it("shows which steps a run again keeps and runs again, and starts the version of the task's worktree", async () => {
  host.run.mockResolvedValue(overRun());
  listsOverRun();
  host.runAgainView.mockResolvedValue(MODIFIED);
  host.runAgain.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  const { router } = renderStrip();
  await openMenu();
  fireEvent.click(
    await screen.findByRole("menuitem", {
      name: "Run again with the modified flow…",
    }),
  );

  const dialog = await screen.findByRole("dialog");
  const rows = within(
    within(dialog).getByRole("list", { name: "Steps of run" }),
  ).getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual([
    "researchkeptunchanged, keeps its run 1 result",
    "implementruns againchanged in this flow",
    "reviewruns againcomes after a step that runs again",
  ]);
  expect(
    within(dialog).getByText(
      "The worktree stays as it is, and kept steps are not redone. A script you changed in this task keeps your change.",
    ),
  ).toBeInTheDocument();
  expect(host.runAgainView).toHaveBeenCalledWith({
    runId: "run-1",
    from: "worktree",
  });
  expect(within(dialog).getByText(/^New version read/u)).toHaveTextContent(
    /^New version read from the worktree of this task$/u,
  );
  expect(within(dialog).queryByText("Run from")).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "Start run 2" }));

  await vi.waitFor(() => {
    expect(host.runAgain).toHaveBeenCalledExactlyOnceWith({
      runId: "run-1",
      from: "worktree",
      ab: null,
      withoutTools: [],
      askToolsOf: [],
    });
  });
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
});

const CHANGED_SCRIPT = {
  role: "flow" as const,
  level: "project" as const,
  root: "/code/platform",
  script: "scripts/ship.sh",
  reason: "changed" as const,
  fingerprint: "f".repeat(64),
  content: "echo ship --fixed\n",
  diff: {
    added: 1,
    removed: 1,
    lines: [
      { change: "removed" as const, before: 1, after: null, text: "echo old" },
      {
        change: "added" as const,
        before: null,
        after: 1,
        text: "echo ship --fixed",
      },
    ],
  },
};

async function startsAgain(
  asked: Partial<PreparedStart> = { questions: [CHANGED_SCRIPT] },
) {
  host.run.mockResolvedValue(overRun());
  listsOverRun();
  host.runAgainView.mockResolvedValue(MODIFIED);
  host.prepare.mockResolvedValue({ ...NOTHING_ASKED, ...asked });
  host.runAgain.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  renderStrip();
  await openMenu();
  fireEvent.click(
    await screen.findByRole("menuitem", {
      name: "Run again with the modified flow…",
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Start run 2" }));
  return screen.findByRole("dialog", {
    name: /^(?:Run the script of this flow|Trust 1 tool|Let \/ship trust|\/ship needs you to sign in)/u,
  });
}

it("asks before a run again about a script that changed, with its diff, then trusts it and starts", async () => {
  const question = await startsAgain();

  expect(within(question).getByText("project, changed")).toBeInTheDocument();
  expect(question).toHaveTextContent("+1 −1");
  expect(host.runAgain).not.toHaveBeenCalled();
  fireEvent.click(
    within(question).getByRole("button", { name: /^Trust and start/u }),
  );

  const again = { runId: "run-1", from: "worktree", ab: null };
  await vi.waitFor(() => {
    expect(host.runAgain).toHaveBeenCalledExactlyOnceWith({
      ...again,
      withoutTools: [],
      askToolsOf: [],
    });
  });
  expect(host.prepare).toHaveBeenCalledExactlyOnceWith(again);
  expect(host.trust).toHaveBeenCalledExactlyOnceWith({
    ...again,
    tools: [],
    flowTrusts: [],
    questions: [CHANGED_SCRIPT],
  });
});

it("signs in to a server from the question of a run again, then starts it", async () => {
  const question = await startsAgain({
    tools: null,
    signIns: [
      { server: "linear", url: "https://mcp.linear.app/mcp", signedIn: false },
    ],
  });
  host.signIn.mockResolvedValue({ state: "signed-in", url: null });
  host.prepare.mockResolvedValue(NOTHING_ASKED);

  fireEvent.click(
    within(question).getByRole("button", { name: "Sign in to linear" }),
  );

  const again = { runId: "run-1", from: "worktree", ab: null };
  await vi.waitFor(() => {
    expect(host.runAgain).toHaveBeenCalledExactlyOnceWith({
      ...again,
      withoutTools: [],
      askToolsOf: [],
    });
  });
  expect(host.signIn).toHaveBeenCalledExactlyOnceWith({
    ...again,
    server: "linear",
  });
});

it("starts nothing when the question is cancelled while it is checked again after a sign-in", async () => {
  const question = await startsAgain({
    tools: null,
    signIns: [
      { server: "linear", url: "https://mcp.linear.app/mcp", signedIn: false },
    ],
  });
  host.signIn.mockResolvedValue({ state: "signed-in", url: null });
  const checked = Promise.withResolvers<PreparedStart>();
  host.prepare.mockReturnValue(checked.promise);
  fireEvent.click(
    within(question).getByRole("button", { name: "Sign in to linear" }),
  );
  await vi.waitFor(() => {
    expect(host.prepare).toHaveBeenCalledTimes(2);
  });

  fireEvent.click(within(question).getByRole("button", { name: "Cancel" }));
  await act(async () => {
    checked.resolve(NOTHING_ASKED);
    await checked.promise;
  });

  await vi.waitFor(() => {
    expect(
      screen.getByRole("button", { name: "Start run 2" }),
    ).not.toHaveAttribute("aria-disabled");
  });
  expect(host.runAgain).not.toHaveBeenCalled();
});

it("checks and starts one run when its start is clicked again before the check, and before the run", async () => {
  await startsAgain();
  const [first] = host.prepare.mock.calls;
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  host.prepare.mockClear();
  const start = await screen.findByRole("button", { name: "Start run 2" });

  fireEvent.click(start);
  fireEvent.click(start);
  const question = await screen.findByRole("dialog", {
    name: "Run the script of this flow?",
  });
  expect(host.prepare).toHaveBeenCalledExactlyOnceWith(...(first ?? []));

  fireEvent.click(
    within(question).getByRole("button", { name: /^Trust and start/u }),
  );
  fireEvent.click(start);

  await vi.waitFor(() => {
    expect(host.runAgain).toHaveBeenCalledOnce();
  });
  expect(host.prepare).toHaveBeenCalledOnce();
  expect(host.trust).toHaveBeenCalledOnce();
});

it("goes back to the steps of the run again when its script is not trusted", async () => {
  const question = await startsAgain();
  fireEvent.click(within(question).getByRole("button", { name: "Cancel" }));

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("dialog", { name: "Run the script of this flow?" }),
    ).not.toBeInTheDocument();
  });
  expect(
    screen.getByRole("button", { name: "Start run 2" }),
  ).toBeInTheDocument();
  expect(host.trust).not.toHaveBeenCalled();
  expect(host.runAgain).not.toHaveBeenCalled();
});

async function startsAgainWithTools() {
  await startsAgain({
    questions: [],
    tools: startTools([startTool({ name: "stats" })]),
  });
  const openedAt = performance.now();
  vi.spyOn(performance, "now").mockReturnValue(openedAt + 1000);
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
}

it("runs again without the tools that are not trusted", async () => {
  await startsAgainWithTools();
  fireEvent.click(screen.getByRole("button", { name: "Start without it" }));

  await vi.waitFor(() => {
    expect(host.runAgain).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ withoutTools: ["stats"] }),
    );
  });
  expect(host.trust).not.toHaveBeenCalled();
});

it.each([
  { answer: /^Trust and start/u, askToolsOf: [], trusts: 1 },
  { answer: "Ask me for its tools", askToolsOf: ["ship"], trusts: 0 },
])(
  "runs again with the answer about a flow that wants to trust its tools: $answer",
  async ({ answer, askToolsOf, trusts }) => {
    host.trust.mockResolvedValue({ trusted: 1 });
    await startsAgain({
      questions: [],
      flowTrusts: [flowTrust({ flow: "ship" })],
    });
    const openedAt = performance.now();
    vi.spyOn(performance, "now").mockReturnValue(openedAt + 1000);
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    fireEvent.click(screen.getByRole("button", { name: answer }));

    await vi.waitFor(() => {
      expect(host.runAgain).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ withoutTools: [], askToolsOf }),
      );
    });
    expect(host.trust).toHaveBeenCalledTimes(trusts);
  },
);

it("asks again before a run again when a tool changed while the question was read", async () => {
  await startsAgainWithTools();
  host.trust.mockResolvedValue({ trusted: 0 });
  fireEvent.click(screen.getByRole("button", { name: /^Trust and start/u }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "A file changed, so nothing started.",
  );
  expect(host.trust).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      tools: [{ name: "stats", fingerprint: "stats-one" }],
    }),
  );
  expect(host.runAgain).not.toHaveBeenCalled();
});

it("asks again when the host refuses a run again whose tool changed after the check", async () => {
  await startsAgainWithTools();
  host.runAgain.mockRejectedValue(new ORPCError("FLOW_START.NOT_TRUSTED"));
  fireEvent.click(screen.getByRole("button", { name: /^Trust and start/u }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "A file changed, so nothing started.",
  );
  expect(host.runAgain).toHaveBeenCalledOnce();
});

it("runs another A/B with only the checked variants and the one typed but not added, keeping the results of the others", async () => {
  host.run.mockResolvedValue(overRun());
  listsOverRun();
  host.runAgainView.mockResolvedValue({
    ...AGAIN,
    ab: {
      stepId: "implement",
      input: "{{ variants }}",
      starts: ["research", "implement"],
      goal: "add billing",
      variants: [
        { value: { label: "careful" }, label: "careful", ran: true },
        { value: { label: "fast" }, label: "fast", ran: false },
      ],
    },
  });
  host.runAgain.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  renderStrip();
  await openMenu();
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Run another A/B…" }),
  );

  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("run 1 result kept")).toBeInTheDocument();
  expect(
    within(dialog).getByText(
      "implement runs over 2 variants: 1 kept from run 1, 1 new. Same commit and same goal as run 1.",
    ),
  ).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "Run fast" }));
  expect(
    within(dialog).getByRole("button", { name: "Launch 0 variants" }),
  ).toBeDisabled();
  fireEvent.click(
    within(dialog).getByRole("checkbox", { name: "Run careful" }),
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Add a variant" }),
  );
  fireEvent.change(
    within(dialog).getByRole("textbox", { name: "New variant label" }),
    { target: { value: "deep" } },
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Launch 2 variants" }),
  );

  await vi.waitFor(() => {
    expect(host.runAgain).toHaveBeenCalledExactlyOnceWith({
      runId: "run-1",
      from: "base",
      withoutTools: [],
      askToolsOf: [],
      ab: {
        from: "implement",
        goal: "add billing",
        variants: [
          { value: { label: "careful" }, checked: true },
          { value: { label: "fast" }, checked: false },
          { value: { label: "deep" }, checked: true },
        ],
      },
    });
  });
});

it("starts another A/B from the last step it may start from, when a step before the variants changed", async () => {
  host.run.mockResolvedValue(overRun());
  listsOverRun();
  host.runAgainView.mockResolvedValue({
    ...AGAIN,
    ab: {
      stepId: "implement",
      input: "{{ variants }}",
      starts: ["research"],
      goal: "add billing",
      variants: [{ value: { label: "fast" }, label: "fast", ran: false }],
    },
  });
  host.runAgain.mockResolvedValue({
    target: { kind: "session", sessionId: NEXT_ID },
  });
  renderStrip();
  await openMenu();
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Run another A/B…" }),
  );

  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByRole("combobox", { name: "Start from" }),
  ).toHaveTextContent("research");
  expect(
    within(dialog).queryByText(/keeps its run 1 result/u),
  ).not.toBeInTheDocument();
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Launch 1 variant" }),
  );

  await vi.waitFor(() => {
    expect(host.runAgain).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        ab: expect.objectContaining({ from: "research" }),
      }),
    );
  });
});

it("offers no launch of another A/B once the flow cannot be launched any more", async () => {
  host.run.mockResolvedValue(overRun());
  listsOverRun();
  host.runAgainView.mockResolvedValue({
    ...AGAIN,
    flowGone: true,
    rows: [],
    ab: {
      stepId: "implement",
      input: "{{ variants }}",
      starts: ["research", "implement"],
      goal: "add billing",
      variants: [{ value: { label: "fast" }, label: "fast", ran: false }],
    },
  });
  renderStrip();
  await openMenu();
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Run another A/B…" }),
  );

  const dialog = await screen.findByRole("dialog");
  expect(
    await within(dialog).findByText(
      "/ship cannot be launched from here any more.",
    ),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("button", { name: "Launch 1 variant" }),
  ).toBeDisabled();
});

function renderFollowing(seq: number) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const root = createRootRoute();
  const step = createRoute({
    getParentRoute: () => root,
    path: "/tasks/$taskId/runs/$runId/steps/$seq",
    component: function Step() {
      const path = useRouterState({
        select: (state) => state.location.pathname,
      });
      return (
        <FlowStrip
          taskId={TASK_ID}
          target={{
            kind: "step",
            runId: "run-1",
            seq: Number(path.split("/").at(-1)),
          }}
          offersNextStep={false}
        />
      );
    },
  });
  const router = createRouter({
    routeTree: root.addChildren([step]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/runs/run-1/steps/${String(seq)}`],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

function listsVariantsDoneAndAChoice(): void {
  const variants = ["plain", "fancy"].map((label, index) => ({
    label,
    rank: index + 1,
    status: "success" as const,
    kept: null,
    skill: null,
    model: null,
    dir: null,
    documents: `variants/${label}`,
    seq: index + 1,
    budget: null,
    budgetReached: false,
    failure: null,
    worktree: null,
  }));
  const played = {
    round: 0,
    looped: false,
    earlierSessionIds: [],
    kept: false,
    item: null,
    sub: null,
    lane: null,
    workspace: "shared" as const,
    merge: null,
    join: null,
    resolving: null,
    agent: null,
    keepFailure: null,
  };
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        taskId: TASK_ID,
        runId: "run-1",
        agent: "claude",
        flowName: "chosen",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "suspended",
        stop: null,
        paused: false,
        stepIndex: 1,
        stepCount: 3,
        outputs: [],
        steps: [
          ...variants.map(({ seq }) => ({
            ...played,
            seq,
            stepId: "build",
            workflow: null,
            status: "success" as const,
            target: { kind: "step" as const, runId: "run-1", seq },
            variants,
          })),
          {
            ...played,
            seq: 3,
            stepId: "pick",
            workflow: null,
            status: "suspended" as const,
            target: { kind: "step" as const, runId: "run-1", seq: 3 },
            variants: null,
          },
        ],
      },
    ],
  });
  host.runStep.mockImplementation(({ seq }) =>
    Promise.resolve({
      run: {
        ...scriptRun(
          seq < 3 ? { kind: "step", runId: "run-1", seq: seq + 1 } : null,
        ),
        seq,
      },
      seq,
      taskId: TASK_ID,
    }),
  );
}

it("follows the run from the landing of a variant step through the variants already done to the step it is on", async () => {
  listsVariantsDoneAndAChoice();
  const { router } = renderFollowing(0);

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/runs/run-1/steps/3`,
    );
  });
});

it("goes past a step already over when the run it follows led there, up to the step the run is on", async () => {
  const over = { first: false };
  host.runStep.mockImplementation(({ seq }) => {
    const isOver = seq === 0 ? over.first : seq < 2;
    return Promise.resolve({
      run: {
        ...scriptRun(
          isOver ? { kind: "step", runId: "run-1", seq: seq + 1 } : null,
        ),
        seq,
      },
      seq,
      taskId: TASK_ID,
    });
  });
  const { router, queryClient } = renderFollowing(0);
  await screen.findByRole("region", { name: "Flow" });

  over.first = true;
  await queryClient.invalidateQueries();

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/runs/run-1/steps/2`,
    );
  });
});

function resumesOnAStepSoonOver(seq: number) {
  const run = { paused: true };
  host.resumeRun.mockImplementation(() => {
    run.paused = false;
    return Promise.resolve({ target: { kind: "step", runId: "run-1", seq } });
  });
  host.runStep.mockImplementation(({ seq: at }) =>
    Promise.resolve({
      run: {
        ...scriptRun(
          !run.paused && at === 1
            ? { kind: "step", runId: "run-1", seq: 2 }
            : null,
        ),
        paused: run.paused,
        status: run.paused ? "waiting" : "running",
        seq: at,
      },
      seq: at,
      taskId: TASK_ID,
    }),
  );
}

it("goes past the step Resume leads to when it is over before its page opens", async () => {
  resumesOnAStepSoonOver(1);
  const { router } = renderFollowing(0);

  fireEvent.click(await screen.findByRole("button", { name: "Resume" }));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/runs/run-1/steps/2`,
    );
  });
});

it("stays on the step Resume goes on with when it is opened again later, once it is over", async () => {
  resumesOnAStepSoonOver(0);
  const { router, queryClient } = renderFollowing(0);
  fireEvent.click(await screen.findByRole("button", { name: "Resume" }));
  await vi.waitFor(() => {
    expect(host.resumeRun).toHaveBeenCalledOnce();
  });
  await queryClient.invalidateQueries();
  await vi.waitFor(() => {
    expect(
      screen.queryByRole("button", { name: "Resume" }),
    ).not.toBeInTheDocument();
  });

  const over: StepTarget = { kind: "step", runId: "run-1", seq: 1 };
  host.runStep.mockImplementation(({ seq }) =>
    Promise.resolve({
      run: { ...scriptRun(seq === 0 ? over : null), seq },
      seq,
      taskId: TASK_ID,
    }),
  );
  await router.navigate({ to: "/archived" });
  queryClient.clear();
  await router.navigate({
    to: "/tasks/$taskId/runs/$runId/steps/$seq",
    params: { taskId: TASK_ID, runId: "run-1", seq: "0" },
  });

  await screen.findByRole("region", { name: "Flow" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(router.state.location.pathname).toBe(
    `/tasks/${TASK_ID}/runs/run-1/steps/0`,
  );
});

it("stays on a variant opened by hand once the run went on past it", async () => {
  listsVariantsDoneAndAChoice();
  const { router } = renderFollowing(1);

  await vi.waitFor(() => {
    expect(host.runStep).toHaveBeenCalledWith({ runId: "run-1", seq: 1 });
    expect(host.taskRuns).toHaveBeenCalled();
  });
  await screen.findByRole("region", { name: "Flow" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(router.state.location.pathname).toBe(
    `/tasks/${TASK_ID}/runs/run-1/steps/1`,
  );
});

it("heads a sub-step with its parent flow and flow: step, and counts both", async () => {
  host.run.mockResolvedValue({
    ...runAt({ stepIndex: 1 }),
    flowName: "final",
    parent: {
      runId: "run-parent",
      seq: 3,
      flowName: "ship-compare",
      stepId: "final",
      stepIndex: 3,
      stepCount: 4,
    },
  });
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("/ship-compare › final › implement");
  expect(strip).toHaveTextContent("Step 4 of 4 · sub-step 2 of 3");
});

const PARENT_RUN = {
  agent: "claude" as const,
  taskId: TASK_ID,
  runId: "run-parent",
  flowName: "ship-compare",
  number: 1,
  keptFrom: null,
  numbered: false,
  status: "waiting" as const,
  stop: { kind: "failed" as const },
  paused: false,
  stepIndex: 1,
  stepCount: 3,
};

it("offers Retry and Skip of the step above on the sub-steps of every variant, once all of them failed", async () => {
  host.runStep.mockImplementation((input: unknown) => {
    const { runId } = input as { runId: string };
    return Promise.resolve({
      run:
        runId === "run-parent"
          ? { ...heldScriptRun({ stop: { kind: "failed" } }), runId, seq: 2 }
          : {
              ...heldScriptRun({ status: "failed" }),
              parent: {
                runId: "run-parent",
                seq: 1,
                flowName: "ship-compare",
                stepId: "try",
                stepIndex: 1,
                stepCount: 3,
              },
            },
      seq: 1,
      taskId: TASK_ID,
    });
  });
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        ...PARENT_RUN,
        outputs: [],
        steps: [1, 2].map((seq) => ({
          ...PLAYED,
          seq,
          stepId: "try",
          target: { kind: "step" as const, runId: "run-parent", seq },
          sub: null,
        })),
      },
    ],
  });
  host.rerunStep.mockResolvedValue({ target: null });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  expect(await screen.findByRole("button", { name: "Skip" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await vi.waitFor(() => {
    expect(host.rerunStep).toHaveBeenCalledExactlyOnceWith({
      runId: "run-parent",
      seq: 2,
    });
  });
});

it("says on the sub-steps of a sub-flow that ended while the flow was pausing that the flow is paused, and resumes it", async () => {
  host.runStep.mockImplementation((input: unknown) => {
    const { runId } = input as { runId: string };
    return Promise.resolve({
      run:
        runId === "run-parent"
          ? {
              ...heldScriptRun({ stop: { kind: "paused" }, paused: true }),
              runId,
            }
          : {
              ...heldScriptRun({ status: "success" }),
              done: true,
              parent: {
                runId: "run-parent",
                seq: 1,
                flowName: "ship-compare",
                stepId: "child",
                stepIndex: 1,
                stepCount: 3,
              },
            },
      seq: 1,
      taskId: TASK_ID,
    });
  });
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        ...PARENT_RUN,
        stop: { kind: "paused" },
        paused: true,
        outputs: [],
        steps: [
          {
            ...PLAYED,
            seq: 1,
            stepId: "child",
            target: { kind: "step", runId: "run-parent", seq: 1 },
            sub: null,
          },
        ],
      },
    ],
  });
  host.resumeRun.mockResolvedValue({ target: null });
  renderStrip({ kind: "step", runId: "run-1", seq: 1 });

  fireEvent.click(await screen.findByRole("button", { name: "Resume" }));
  await vi.waitFor(() => {
    expect(host.resumeRun).toHaveBeenCalledExactlyOnceWith({
      runId: "run-parent",
    });
  });
});

it("shows no sub-step heading on a top-level step", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 1 }));
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).not.toHaveTextContent("›");
  expect(strip).not.toHaveTextContent("sub-step");
  expect(strip).toHaveTextContent("Step 2 of 3");
});

it("says under the strip of a stopped run which file still has a conflict", async () => {
  host.run.mockResolvedValue({
    ...runAt({ stepIndex: 0 }),
    status: "canceled",
  });
  host.leftConflict.mockResolvedValue({ files: ["prix.ts"], restorable: true });
  renderStrip();

  expect(
    await screen.findByText("prix.ts still has a conflict"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Put the files back" }),
  ).toBeEnabled();
});

it("offers no Next step while a file of the merge waits for a person to choose its version", async () => {
  host.run.mockResolvedValue({
    ...runAt({ stepIndex: 0 }),
    conflict: { seq: 0, lane: "design", leavable: true },
  });
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        agent: "claude",
        taskId: TASK_ID,
        runId: "run-1",
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "waiting",
        stop: null,
        paused: false,
        stepIndex: 0,
        stepCount: 3,
        steps: [
          {
            ...PLAYED,
            seq: 0,
            stepId: "merge",
            status: "waiting",
            target: { kind: "step", runId: "run-1", seq: 0 },
            merge: {
              phase: "held",
              lanes: [
                {
                  lane: "design",
                  outcome: "conflict",
                  paths: ["icon.png"],
                  hunks: 0,
                  unmarked: [
                    {
                      path: "icon.png",
                      names: ["icon.png"],
                      versions: { before: "changed", lane: "changed" },
                      from: { kind: "lane", lane: "docs" },
                      edited: false,
                      chosen: null,
                    },
                  ],
                },
              ],
              next: null,
              failure: "choice",
              resolve: {
                agent: null,
                model: "sonnet",
                effort: "medium",
                always: false,
              },
              agent: null,
            },
            sub: null,
          },
        ],
        outputs: [],
      },
    ],
  });
  renderStrip();

  expect(
    await screen.findByText("docs and design both changed icon.png"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /^Next step/u }),
  ).not.toBeInTheDocument();
  press("next-flow-step");
  expect(host.next).not.toHaveBeenCalled();
});
