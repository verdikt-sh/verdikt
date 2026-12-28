import type { ForegroundCommands, TaskCostRead, TaskRun } from "@repo/sdk";
import type {
  RunCodeCountsRead,
  RunCodeFileDiffRead,
  RunCodeFileInput,
  RunCodeInput,
  RunCodeRead,
  RunCodesInput,
  RunCodesRead,
  WorkFromInput,
  WorkFromView,
} from "@repo/sdk/checkpoint";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { RunList } from "~/features/task-view/components/run-list";

const host = vi.hoisted(() => ({
  runCodes: vi.fn<(input: RunCodesInput) => Promise<RunCodesRead>>(),
  runCodeCounts: vi.fn<(input: RunCodesInput) => Promise<RunCodeCountsRead>>(),
  runCode: vi.fn<(input: RunCodeInput) => Promise<RunCodeRead>>(),
  runCodeFile:
    vi.fn<(input: RunCodeFileInput) => Promise<RunCodeFileDiffRead>>(),
  workFromView: vi.fn<(input: WorkFromInput) => Promise<WorkFromView | null>>(),
  workFrom:
    vi.fn<(input: WorkFromInput) => Promise<{ branch: string | null }>>(),
}));
const terminals = vi.hoisted(() => ({
  foregroundCommands: vi.fn<() => Promise<ForegroundCommands>>(),
}));
const costs = vi.hoisted(() => ({
  ofTask: vi.fn<() => Promise<TaskCostRead>>(),
}));
const toasts = vi.hoisted(() => ({ notifyFailure: vi.fn<() => void>() }));

vi.mock("~/lib/notify", () => toasts);

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ checkpoint: host, terminal: terminals, cost: costs });
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const FROM = "a".repeat(40);
const TO = "b".repeat(40);

const RESTARTED = {
  runs: [
    {
      runId: "run-1",
      beforeRestart: null,
      branch: "demo/ship",
      source: "checkpoint" as const,
    },
    {
      runId: "run-2",
      beforeRestart: 1,
      branch: "demo/ship-run-2",
      source: "checkpoint" as const,
    },
    {
      runId: "run-2",
      beforeRestart: null,
      branch: "demo/ship-run-2-restart-1",
      source: "worktree" as const,
    },
  ],
};

const CODE: RunCodeRead = {
  from: FROM,
  to: TO,
  files: [
    { path: "gone.txt", change: "D", added: 0, removed: 1, committed: false },
    { path: "src/a.ts", change: "A", added: 1, removed: 0, committed: true },
  ],
  documents: [
    { name: "plan.md", path: "t/plan.md", onDisk: "t/plan.md" },
    { name: "report.md", path: "t/report.md", onDisk: null },
  ],
};

function run(number: number, more: Partial<TaskRun> = {}): TaskRun {
  return {
    taskId: TASK_ID,
    runId: `run-${String(number)}`,
    flowName: "ship",
    number,
    keptFrom: null,
    numbered: true,
    status: "success",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 1,
    steps: [],
    outputs: [],
    agent: "claude",
    ...more,
  };
}

function show(runs: readonly TaskRun[] = [run(1), run(2)]) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <TooltipProvider>
          <RunList taskId={TASK_ID} runs={runs} />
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
  return router;
}

function row(title: string): Promise<HTMLElement> {
  return screen.findByRole("listitem", { name: title });
}

beforeEach(() => {
  costs.ofTask.mockResolvedValue(null);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(28);
  host.runCodes.mockResolvedValue({
    runs: [
      {
        runId: "run-1",
        beforeRestart: null,
        branch: "demo/ship",
        source: "checkpoint",
      },
      {
        runId: "run-2",
        beforeRestart: null,
        branch: "demo/ship-run-2",
        source: "worktree",
      },
    ],
  });
  host.runCodeCounts.mockResolvedValue({
    runs: [
      {
        runId: "run-1",
        beforeRestart: null,
        files: 10,
        added: 18,
        removed: 3,
        uncommitted: 6,
        documents: 2,
      },
      {
        runId: "run-2",
        beforeRestart: null,
        files: 1,
        added: 1,
        removed: 0,
        uncommitted: 0,
        documents: 1,
      },
    ],
  });
  host.workFromView.mockResolvedValue({
    branch: "demo/ship",
    created: false,
    blocked: null,
  });
  host.workFrom.mockResolvedValue({ branch: "demo/ship" });
  terminals.foregroundCommands.mockResolvedValue({ commands: [] });
  host.runCode.mockResolvedValue(CODE);
  host.runCodeFile.mockResolvedValue({
    kind: "lines",
    diff: {
      added: 0,
      removed: 1,
      lines: [{ change: "removed", before: 1, after: null, text: "bye" }],
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const read of Object.values(host)) read.mockReset();
  toasts.notifyFailure.mockReset();
});

it("lists the runs newest first, each with its branch, its files and its documents, and reads no code", async () => {
  show();

  const first = await row("Run 1");
  await vi.waitFor(() => {
    expect(first).toHaveTextContent(
      /demo\/ship10 files\+18 −36 files not committed2 documents/u,
    );
  });
  expect(
    screen
      .getAllByRole("listitem")
      .map((item) => item.getAttribute("aria-label")),
  ).toEqual(["Run 2", "Run 1"]);
  const second = await row("Run 2");
  expect(second).toHaveTextContent("in the worktree");
  expect(second).toHaveTextContent(/1 file\+1 −01 document/u);
  expect(second).not.toHaveTextContent("not committed");
  expect(first).not.toHaveTextContent("in the worktree");
  expect(host.runCode).not.toHaveBeenCalled();
  expect(host.runCodeFile).not.toHaveBeenCalled();
});

it("shows the runs before anything was read of their code", async () => {
  host.runCodes.mockReturnValue(new Promise(() => undefined));
  host.runCodeCounts.mockReturnValue(new Promise(() => undefined));
  show();

  expect(await row("Run 1")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "See code of Run 1" }),
  ).toBeEnabled();
});

it("opens the code of a run read only, a deleted and an uncommitted file included", async () => {
  show();
  fireEvent.click(
    await screen.findByRole("button", { name: "See code of Run 1" }),
  );

  const dialog = await screen.findByRole("dialog", { name: "Code of Run 1" });
  await vi.waitFor(() => {
    expect(dialog).toHaveTextContent("Read only, on demo/ship");
  });
  const gone = await within(dialog).findByRole("button", {
    name: /gone\.txt/u,
  });
  expect(gone).toHaveAttribute("aria-pressed", "true");
  expect(gone).toHaveTextContent(/^Dgone\.txtnot committed\+0 −1$/u);
  expect(host.runCode).toHaveBeenCalledWith({
    taskId: TASK_ID,
    runId: "run-1",
    beforeRestart: null,
    against: null,
  });
  expect(
    await within(dialog).findByRole("region", { name: "Changes to gone.txt" }),
  ).toHaveTextContent("bye");

  fireEvent.click(within(dialog).getByRole("button", { name: /src\/a\.ts/u }));
  await vi.waitFor(() => {
    expect(host.runCodeFile).toHaveBeenLastCalledWith({
      taskId: TASK_ID,
      from: FROM,
      to: TO,
      path: "src/a.ts",
    });
  });
});

it("compares an older run with the one in the worktree, the newer as the subject, and gives the focus back", async () => {
  show();
  const user = userEvent.setup();
  const menu = await screen.findByRole("button", { name: "Actions of Run 1" });
  expect(
    screen.queryByRole("button", { name: "Actions of Run 2" }),
  ).not.toBeInTheDocument();
  await user.click(menu);
  await user.click(
    await screen.findByRole("menuitem", { name: "Compare with Run 2" }),
  );

  const dialog = await screen.findByRole("dialog", { name: "Code of Run 2" });
  expect(
    within(dialog).getByRole("combobox", { name: "Compared with" }),
  ).toHaveTextContent("Compared with Run 1");
  expect(host.runCode).toHaveBeenCalledWith({
    taskId: TASK_ID,
    runId: "run-2",
    beforeRestart: null,
    against: { runId: "run-1", beforeRestart: null },
  });
  await user.click(within(dialog).getByRole("button", { name: "Close" }));
  await vi.waitFor(() => {
    expect(menu).toHaveFocus();
  });
});

it("opens a document still on disk in the reader, and shows another one in place", async () => {
  const router = show();
  await row("Run 1");
  fireEvent.click(screen.getByRole("button", { name: "See code of Run 1" }));
  fireEvent.click(await screen.findByRole("button", { name: "report.md" }));
  await vi.waitFor(() => {
    expect(host.runCodeFile).toHaveBeenLastCalledWith({
      taskId: TASK_ID,
      from: FROM,
      to: TO,
      path: "t/report.md",
    });
  });

  fireEvent.click(screen.getByRole("button", { name: "plan.md" }));
  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(JSON.stringify(router.state.location.search)).toContain("t/plan.md");
});

it("says the code of an older run was not kept, and offers nothing to open", async () => {
  host.runCodes.mockResolvedValue({
    runs: [
      { runId: "run-1", beforeRestart: null, branch: null, source: null },
      {
        runId: "run-2",
        beforeRestart: null,
        branch: "demo/ship",
        source: "worktree",
      },
    ],
  });
  show();

  await vi.waitFor(async () => {
    expect(await row("Run 1")).toHaveTextContent(
      "The code of this run was not kept.",
    );
  });
  expect(
    within(await row("Run 1")).queryByRole("button"),
  ).not.toBeInTheDocument();
});

it("shows no list for a task without a worktree of its own", async () => {
  host.runCodes.mockResolvedValue(null);
  show();

  await vi.waitFor(() => {
    expect(host.runCodes).toHaveBeenCalled();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});

it("says a read failed, for the list and for a run, and keeps the rows", async () => {
  host.runCodes.mockRejectedValue(new Error("broken"));
  host.runCode.mockRejectedValue(new Error("broken"));
  show();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The code of the runs could not be read.",
  );
  fireEvent.click(screen.getByRole("button", { name: "See code of Run 1" }));
  expect(
    await screen.findByText("The code of Run 1 could not be read."),
  ).toBeInTheDocument();
});

it("says a run whose files were not counted, and keeps its code open to read", async () => {
  host.runCodeCounts.mockRejectedValue(new Error("broken"));
  show();

  await vi.waitFor(async () => {
    expect(await row("Run 1")).toHaveTextContent(
      "Its files could not be counted.",
    );
  });
  expect(
    screen.getByRole("button", { name: "See code of Run 1" }),
  ).toBeEnabled();
});

it("keeps the file read when the comparison changes", async () => {
  Element.prototype.scrollIntoView = vi.fn<() => void>();
  show();
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Actions of Run 1" }),
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Compare with Run 2" }),
  );
  await user.click(await screen.findByRole("button", { name: /src\/a\.ts/u }));
  const select = screen.getByRole("combobox", { name: "Compared with" });
  select.focus();
  await user.keyboard("{Enter}");
  await user.click(
    await screen.findByRole("option", { name: "Since the start of the task" }),
  );

  await vi.waitFor(() => {
    expect(host.runCode).toHaveBeenLastCalledWith({
      taskId: TASK_ID,
      runId: "run-2",
      beforeRestart: null,
      against: null,
    });
  });
  expect(
    await screen.findByRole("button", { name: /src\/a\.ts/u }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(select).toHaveFocus();
});

it("says two runs hold the same code rather than an empty list", async () => {
  host.runCode.mockResolvedValue({
    from: FROM,
    to: TO,
    files: [],
    documents: [],
  });
  show();
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Actions of Run 1" }),
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Compare with Run 2" }),
  );

  expect(
    await screen.findByText("Run 2 and Run 1 hold the same code."),
  ).toBeInTheDocument();
});

async function askToWorkFrom(title: string): Promise<HTMLElement> {
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: `Actions of ${title}` }),
  );
  await user.click(
    await screen.findByRole("menuitem", { name: `Work from ${title}…` }),
  );
  return screen.findByRole("dialog", { name: `Work from ${title}?` });
}

it("works from an earlier run once it was told what comes back and what is kept", async () => {
  show();
  const dialog = await askToWorkFrom("Run 1");

  expect(dialog).toHaveTextContent(
    "The worktree goes back to demo/ship, with the documents and the 6 files not committed of Run 1.",
  );
  expect(dialog).toHaveTextContent(
    "Run 2 is kept as it is now, your own changes included. You can come back to it from this list.",
  );
  expect(dialog).toHaveTextContent(
    "If demo/ship got other commits since, it is left alone and the code goes on a new branch.",
  );
  expect(within(dialog).queryByRole("status")).not.toBeInTheDocument();
  expect(host.workFrom).not.toHaveBeenCalled();
  const read = host.runCodes.mock.calls.length;

  fireEvent.click(
    within(dialog).getByRole("button", { name: "Work from Run 1" }),
  );

  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.workFrom).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    runId: "run-1",
    beforeRestart: null,
  });
  expect(host.runCodes.mock.calls.length).toBeGreaterThan(read);
  expect(toasts.notifyFailure).not.toHaveBeenCalled();
});

it("names the new branch when the one of the run moved on", async () => {
  host.workFromView.mockResolvedValue({
    branch: "demo/ship-back-1",
    created: true,
    blocked: null,
  });
  show();
  const dialog = await askToWorkFrom("Run 1");

  await vi.waitFor(() => {
    expect(dialog).toHaveTextContent(
      "The code goes on a new branch, demo/ship-back-1.",
    );
  });
});

it("warns that a command still runs in a terminal, and stops nothing", async () => {
  terminals.foregroundCommands.mockResolvedValue({ commands: ["pnpm dev"] });
  show();
  const dialog = await askToWorkFrom("Run 1");

  expect(await within(dialog).findByRole("status")).toHaveTextContent(
    "pnpm dev is still running in the terminal: its files change under it.",
  );
  expect(
    within(dialog).getByRole("button", { name: "Work from Run 1" }),
  ).toBeEnabled();
});

it("says why it cannot work from a run now, and starts nothing", async () => {
  const blocked = "A merge is under way in this worktree.";
  host.workFromView.mockResolvedValue({
    branch: "demo/ship",
    created: false,
    blocked,
  });
  show();
  const dialog = await askToWorkFrom("Run 1");

  expect(await within(dialog).findByText(blocked)).toBeInTheDocument();
  expect(
    within(dialog).getByRole("button", { name: "Work from Run 1" }),
  ).toBeDisabled();
});

it("says the worktree could not go back to a run", async () => {
  host.workFrom.mockRejectedValue(new Error("broken"));
  show();
  const dialog = await askToWorkFrom("Run 1");
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Work from Run 1" }),
  );

  await vi.waitFor(() => {
    expect(toasts.notifyFailure).toHaveBeenCalledWith(
      expect.any(Error),
      "RUN_CODE.NOT_WORKED_FROM",
    );
  });
});

it("keeps what a run was before its restart in the list, to see, compare and work from", async () => {
  host.runCodes.mockResolvedValue(RESTARTED);
  show();
  await row("Run 2, before restart 1");

  expect(
    screen
      .getAllByRole("listitem")
      .map((item) => item.getAttribute("aria-label")),
  ).toEqual(["Run 2", "Run 2, before restart 1", "Run 1"]);
  fireEvent.click(
    screen.getByRole("button", { name: "See code of Run 2, before restart 1" }),
  );
  await screen.findByRole("dialog", {
    name: "Code of Run 2, before restart 1",
  });
  expect(host.runCode).toHaveBeenCalledWith({
    taskId: TASK_ID,
    runId: "run-2",
    beforeRestart: 1,
    against: null,
  });
});

it("compares a run with what it was before its restart", async () => {
  host.runCodes.mockResolvedValue(RESTARTED);
  show([run(1), run(2)]);
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", {
      name: "Actions of Run 2, before restart 1",
    }),
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Compare with Run 2" }),
  );

  await screen.findByRole("dialog", { name: "Code of Run 2" });
  expect(host.runCode).toHaveBeenCalledWith({
    taskId: TASK_ID,
    runId: "run-2",
    beforeRestart: null,
    against: { runId: "run-2", beforeRestart: 1 },
  });
});

it("says what a run cost on the run, and not on what it was before its restart", async () => {
  host.runCodes.mockResolvedValue(RESTARTED);
  costs.ofTask.mockResolvedValue({
    total: { usd: 7, notKnown: [] },
    runs: [
      { runId: "run-1", parent: null, amount: { usd: 1, notKnown: [] } },
      {
        runId: "failed sub-flow of run-1",
        parent: { runId: "run-1", seq: 0, attempt: 0 },
        amount: { usd: 4, notKnown: [] },
      },
      { runId: "run-2", parent: null, amount: { usd: 2, notKnown: [] } },
    ],
    steps: [],
    sessions: [],
  });
  show();

  await screen.findByText("$2.00");
  const rows = screen.getAllByRole("listitem");
  expect(
    rows.map((item) => within(item).queryByText(/^\$/)?.textContent ?? null),
  ).toEqual(["$2.00", null, "$5.00"]);
});

it("lists a first run once a restart kept what it was", async () => {
  host.runCodes.mockResolvedValue({ runs: RESTARTED.runs.slice(1) });
  show([run(2)]);

  expect(await row("Run 2, before restart 1")).toBeInTheDocument();
});

it("lists nothing for a run alone", async () => {
  host.runCodes.mockResolvedValue({ runs: RESTARTED.runs.slice(2) });
  show([run(2)]);

  await vi.waitFor(() => {
    expect(host.runCodes).toHaveBeenCalledOnce();
  });
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});
