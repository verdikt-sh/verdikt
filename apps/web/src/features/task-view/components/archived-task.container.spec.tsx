import type { StepScriptRuns, StepsOfRunRead, TaskRuns } from "@repo/sdk";
import type { ArchivedDocuments, ArchivedTaskRead } from "@repo/sdk/archive";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  ARCHIVED_TASK,
  ARCHIVED_TASK_ID,
  openArchivedPage,
  WRITE_SESSION_ID,
} from "~/__tests__/archived-pages";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { ArchivedTaskContainer } from "~/features/task-view/archived-task.container";
import { MESSAGES } from "~/lib/messages";

const host = vi.hoisted(() => ({
  task: vi.fn<(input: unknown) => Promise<ArchivedTaskRead>>(),
  documents: vi.fn<(input: unknown) => Promise<ArchivedDocuments>>(),
  taskRuns: vi.fn<(input: unknown) => Promise<TaskRuns>>(),
  stepsOfRun: vi.fn<(input: unknown) => Promise<StepsOfRunRead>>(),
  scriptRuns: vi.fn<(input: unknown) => Promise<StepScriptRuns>>(),
  restore: vi.fn<(input: unknown) => Promise<never>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const { CONNECTED_TO_NORTHWIND } = await import("~/__tests__/server-state");
  return fakeHost({
    archive: {
      task: (input) => host.task(input),
      documents: (input) => host.documents(input),
    },
    server: { get: () => Promise.resolve(CONNECTED_TO_NORTHWIND) },
    task: { restore: (input) => host.restore(input) },
    flow: {
      taskRuns: (input) => host.taskRuns(input),
      stepsOfRun: (input) => host.stepsOfRun(input),
    },
    script: { runs: (input) => host.scriptRuns(input) },
    claudeCode: {
      find: () =>
        Promise.resolve({
          installation: { path: "/usr/local/bin/claude", version: "2.1.0" },
        }),
    },
  });
});

const RUN_ID = "run-1";

const REVIEW_SESSION_ID = "0190a4c0-0000-7000-8000-000000000012";

type StepWithRuns = NonNullable<StepsOfRunRead>["steps"][number];
type StepRun = StepWithRuns["stepRuns"][number];

function stepRun(overrides: Partial<StepRun> & Pick<StepRun, "seq">): StepRun {
  return {
    stepId: "",
    round: 0,
    looped: false,
    status: "success",
    target: { kind: "step", runId: RUN_ID, seq: overrides.seq },
    earlierSessionIds: [],
    item: null,
    kept: false,
    variants: null,
    keepFailure: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    agent: null,
    workflow: null,
    outputs: [],
    answer: null,
    startedAt: "2026-11-12T10:00:00.000Z",
    endedAt: "2026-11-12T10:00:41.000Z",
    attempts: [],
    ...overrides,
  };
}

function step(
  overrides: Partial<StepWithRuns> & Pick<StepWithRuns, "id">,
): StepWithRuns {
  return {
    kind: "skill",
    does: "",
    next: [],
    status: "success",
    session: "new",
    max: null,
    stepRuns: [],
    agent: null,
    ...overrides,
  };
}

const STEPS: StepWithRuns[] = [
  step({
    id: "collect",
    kind: "script",
    session: null,
    stepRuns: [stepRun({ seq: 0, stepId: "collect" })],
  }),
  step({
    id: "write",
    agent: "claude",
    stepRuns: [
      stepRun({
        seq: 1,
        stepId: "write",
        target: { kind: "session", sessionId: WRITE_SESSION_ID },
        startedAt: "2026-11-12T10:01:00.000Z",
        endedAt: "2026-11-12T10:07:00.000Z",
      }),
    ],
  }),
  step({
    id: "review",
    agent: "claude",
    status: "failed",
    stepRuns: [
      stepRun({
        seq: 2,
        stepId: "review",
        status: "failed",
        target: { kind: "session", sessionId: REVIEW_SESSION_ID },
        attempts: [
          {
            attempt: 0,
            sessionId: REVIEW_SESSION_ID,
            status: "failed",
            failure: "Claude ended without writing report.md",
            exitCode: null,
            signal: null,
            startedAt: "2026-11-12T10:07:00.000Z",
            endedAt: "2026-11-12T10:10:00.000Z",
          },
        ],
        startedAt: "2026-11-12T10:07:00.000Z",
        endedAt: "2026-11-12T10:10:00.000Z",
      }),
    ],
  }),
  step({ id: "send", status: null }),
];

function flowRun(): TaskRuns {
  return {
    runs: [
      {
        taskId: ARCHIVED_TASK_ID,
        runId: RUN_ID,
        flowName: "client-report",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "failed",
        stop: { kind: "failed" },
        paused: false,
        stepIndex: 2,
        stepCount: 4,
        steps: STEPS.flatMap(({ stepRuns }) =>
          stepRuns.map(
            ({
              outputs: _outputs,
              answer: _answer,
              startedAt: _startedAt,
              endedAt: _endedAt,
              attempts: _attempts,
              ...ran
            }) => ({ ...ran, sub: null }),
          ),
        ),
        outputs: [],
        agent: "claude",
      },
    ],
  };
}

function openTask() {
  return openArchivedPage({
    at: "/archived/tasks/$archivedTaskId/",
    path: `/archived/tasks/${ARCHIVED_TASK_ID}`,
    screen: <ArchivedTaskContainer />,
  });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(900);
  }
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2026-11-15T12:00:00.000Z"),
  });
  host.task.mockReset().mockResolvedValue(ARCHIVED_TASK);
  host.documents
    .mockReset()
    .mockResolvedValue({ place: "here", documents: [] });
  host.taskRuns.mockReset().mockResolvedValue({ runs: [] });
  host.stepsOfRun.mockReset().mockResolvedValue(null);
  host.scriptRuns.mockReset().mockResolvedValue({ runs: [] });
  host.restore.mockReset().mockReturnValue(new Promise(() => undefined));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows what the task was, that its files are gone, and its way back to Archived", async () => {
  openTask();

  expect(
    await screen.findByRole("heading", {
      level: 1,
      name: "Rename the export button",
    }),
  ).toBeVisible();
  const page = screen.getByRole("main", { name: "Archived task" });
  expect(page).toHaveTextContent("website");
  expect(page).toHaveTextContent("verdikt/rename-the-export-button");
  expect(page).toHaveTextContent("Archived, its files are off this Mac");
  const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(
    within(breadcrumb).getByRole("link", { name: "Archived" }),
  ).toHaveAttribute("href", "/archived");
});

it.each([
  { files: "here" as const, text: "Archived, its files are still on this Mac" },
  { files: "checkout" as const, text: "Archived, it worked in your checkout" },
])("says where the files of the task are: $files", async ({ files, text }) => {
  host.task.mockResolvedValue({ ...ARCHIVED_TASK, files });

  openTask();

  expect(await screen.findByText(text)).toBeVisible();
});

it("offers Restore and nothing else to do", async () => {
  openTask();

  const restore = await screen.findByRole("button", { name: "Restore" });
  expect(screen.getAllByRole("button")).toEqual([restore]);
  await waitFor(() => {
    expect(restore).not.toHaveAttribute("aria-disabled");
  });

  fireEvent.click(restore);

  await waitFor(() => {
    expect(host.restore).toHaveBeenCalledWith({ taskId: ARCHIVED_TASK_ID });
  });
});

it("links only the sessions whose conversation is kept", async () => {
  host.task.mockResolvedValue({
    ...ARCHIVED_TASK,
    sessions: [
      ...ARCHIVED_TASK.sessions,
      {
        id: REVIEW_SESSION_ID,
        title: "Review with Codex",
        agent: "codex",
        lastActiveAt: "2026-11-12T10:00:00.000Z",
        hasConversation: false,
      },
    ],
  });

  openTask();

  expect(
    await screen.findByRole("link", { name: /Write the label/ }),
  ).toHaveAttribute(
    "href",
    `/archived/tasks/${ARCHIVED_TASK_ID}/sessions/${WRITE_SESSION_ID}`,
  );
  expect(screen.getByText("Review with Codex")).toBeVisible();
  expect(
    screen.queryByRole("link", { name: /Review with Codex/ }),
  ).not.toBeInTheDocument();
});

it("shows the steps of a run with what each took, and opens only what is kept", async () => {
  host.taskRuns.mockResolvedValue(flowRun());
  host.stepsOfRun.mockResolvedValue({
    startedAt: "2026-11-12T10:00:00.000Z",
    source: null,
    steps: STEPS,
  });
  host.scriptRuns.mockResolvedValue({
    runs: [
      {
        seq: 0,
        attempt: 0,
        ending: "code",
        exitCode: 0,
        startedAt: "2026-11-12T10:00:00.000Z",
        endedAt: "2026-11-12T10:00:41.000Z",
      },
    ],
  });

  openTask();

  const steps = await screen.findByRole("list", { name: "Steps" });
  const [collect, write, review, send] = within(steps).getAllByRole("listitem");
  expect(collect).toHaveTextContent("41s");
  expect(within(collect as HTMLElement).getByRole("link")).toHaveAttribute(
    "href",
    `/archived/tasks/${ARCHIVED_TASK_ID}/runs/${RUN_ID}/steps/0`,
  );
  expect(write).toHaveTextContent("6m");
  expect(within(write as HTMLElement).getByRole("link")).toHaveAttribute(
    "href",
    `/archived/tasks/${ARCHIVED_TASK_ID}/sessions/${WRITE_SESSION_ID}`,
  );
  expect(review).toHaveTextContent("Claude ended without writing report.md");
  expect(
    within(review as HTMLElement).queryByRole("link"),
  ).not.toBeInTheDocument();
  expect(send).toHaveTextContent("Not reached");
  expect(
    within(send as HTMLElement).queryByRole("link"),
  ).not.toBeInTheDocument();
  const run = screen.getByRole("region", { name: "Flow run" });
  expect(run).toHaveTextContent("Took 10m");
  expect(run).toHaveTextContent(
    "Some steps of this run can't be opened on this Mac.",
  );
  expect(screen.queryByText("Write the label")).not.toBeInTheDocument();

  fireEvent.click(within(run).getByRole("button", { expanded: true }));

  expect(screen.queryByRole("list", { name: "Steps" })).not.toBeInTheDocument();
});

it("says the steps could not be loaded, not that they are lost, when the logs cannot be listed", async () => {
  host.taskRuns.mockResolvedValue(flowRun());
  host.stepsOfRun.mockResolvedValue({
    startedAt: "2026-11-12T10:00:00.000Z",
    source: null,
    steps: STEPS,
  });
  host.scriptRuns.mockRejectedValue(new Error("no answer"));

  openTask();

  expect(
    await screen.findByText(MESSAGES["FLOW_RUN.STEPS_NOT_LOADED"].text),
  ).toBeVisible();
  expect(screen.queryByText(/can't be opened/)).not.toBeInTheDocument();
});

it("keeps the sessions on the page when the runs cannot be loaded", async () => {
  host.taskRuns.mockRejectedValue(new Error("no answer"));

  openTask();

  expect(
    await screen.findByText(MESSAGES["ARCHIVED.RUNS_NOT_LOADED"].text),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: /Write the label/ })).toBeVisible();
});

it("links each document to its page", async () => {
  host.documents.mockResolvedValue({
    place: "here",
    documents: [
      {
        path: ".verdikt/tasks/rename/report.md",
        kind: "markdown",
        title: "The report",
        excerpt: "Two labels.",
        initialPrompt: false,
      },
    ],
  });

  openTask();

  expect(
    await screen.findByRole("link", { name: /report\.md/ }),
  ).toHaveAttribute(
    "href",
    `/archived/tasks/${ARCHIVED_TASK_ID}/documents/.verdikt/tasks/rename/report.md`,
  );
});

it("names the organisation to connect to when its server holds the documents and does not answer", async () => {
  host.task.mockResolvedValue({
    ...ARCHIVED_TASK,
    orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  });
  host.documents.mockResolvedValue({
    place: "unreachable",
    documents: [
      {
        path: ".verdikt/tasks/rename/report.md",
        kind: "markdown",
        title: "report.md",
        excerpt: "",
        initialPrompt: false,
      },
    ],
  });

  openTask();

  expect(
    await screen.findByText("Connect to Northwind to open its documents."),
  ).toBeVisible();
  expect(screen.getAllByText("report.md")).not.toHaveLength(0);
  expect(
    screen.queryByRole("link", { name: /report\.md/ }),
  ).not.toBeInTheDocument();
});

it("goes to the live task when it was restored since", async () => {
  host.task.mockResolvedValue(null);

  const router = openTask();

  expect(await screen.findByText("Live task")).toBeVisible();
  expect(router.state.location.pathname).toBe(`/tasks/${ARCHIVED_TASK_ID}`);
});
