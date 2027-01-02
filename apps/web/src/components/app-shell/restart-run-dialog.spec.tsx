import type { FlowRun, ForegroundCommands } from "@repo/sdk";
import type {
  RestartCode,
  RestartCodeInput,
  RunCodesRead,
} from "@repo/sdk/checkpoint";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { RestartRunDialog } from "~/components/app-shell/restart-run-dialog";

const host = vi.hoisted(() => ({
  restartCode:
    vi.fn<(input: RestartCodeInput) => Promise<RestartCode | null>>(),
  runCodes: vi.fn<() => Promise<RunCodesRead>>(),
  foregroundCommands: vi.fn<() => Promise<ForegroundCommands>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    checkpoint: { restartCode: host.restartCode, runCodes: host.runCodes },
    terminal: { foregroundCommands: host.foregroundCommands },
  });
});

const STEP = {
  kind: "script",
  path: "scripts/step.sh",
  outputs: {},
  transition: "goes-on",
  status: "success",
  round: 0,
} as const;

const RUN: FlowRun = {
  runId: "run-2",
  status: "success",
  flowName: "ship",
  source: null,
  steps: [
    { ...STEP, id: "plan" },
    { ...STEP, id: "code" },
  ],
  seq: 2,
  stepIndex: 1,
  round: 0,
  missing: [],
  stop: null,
  paused: false,
  conflict: null,
  suspension: null,
  answer: null,
  done: true,
  upcoming: null,
  next: null,
  parent: null,
  continues: false,
  skipTo: [],
  reruns: [],
};

const THERE: RestartCode = {
  branch: "demo/ship-run-2",
  created: false,
  blocked: null,
  isThere: true,
  after: "plan",
};

beforeEach(() => {
  host.restartCode.mockReset().mockResolvedValue(THERE);
  host.runCodes.mockReset().mockResolvedValue({ runs: [] });
  host.foregroundCommands.mockReset().mockResolvedValue({ commands: [] });
});

function show(): HTMLElement {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RestartRunDialog
        taskId="t1"
        flow={RUN}
        index={1}
        restarting={false}
        onRestart={() => undefined}
        onClose={() => undefined}
      />
    </QueryClientProvider>,
  );
  return screen.getByRole("dialog");
}

it.each<{ code: Partial<RestartCode>; told: string }>([
  {
    code: {},
    told: "The files go back to what they were after plan, still on demo/ship-run-2. Files git ignores stay as they are now.What the run did so far is kept as it is now, your own changes included. Find it under Runs, on the task page.",
  },
  {
    code: { created: true, branch: "demo/ship-run-2-restart-1", after: null },
    told: "The files go back to what they were at the start, on a new branch, demo/ship-run-2-restart-1.",
  },
  {
    code: { isThere: false },
    told: "after plan, on its own branch, demo/ship-run-2. Files git ignores stay as they are now.The run in the worktree is kept as it is now",
  },
])("says which files come back, and where: $code", async ({ code, told }) => {
  host.restartCode.mockResolvedValue({ ...THERE, ...code });
  const dialog = show();

  await vi.waitFor(() => {
    expect(dialog).toHaveTextContent(told);
  });
  expect(host.restartCode).toHaveBeenCalledWith({ runId: "run-2", index: 1 });
  expect(screen.getByRole("button", { name: /^Restart/u })).toBeEnabled();
});

it("says the files stay as they are for a step no copy was kept of", async () => {
  host.restartCode.mockResolvedValue(null);
  show();

  expect(
    await screen.findByText(
      "Verdikt kept no copy of the files from before this step: they stay as they are now.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Restart/u })).toBeEnabled();
  expect(host.foregroundCommands).not.toHaveBeenCalled();
});

it("never says the files stay when it could not read whether they change", async () => {
  host.restartCode.mockRejectedValue(new Error("broken"));
  const dialog = show();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Verdikt could not read which files this restart gives back.",
  );
  expect(dialog).not.toHaveTextContent("they stay as they are now");
});

it("says why the files cannot go back now, and restarts nothing", async () => {
  const blocked = "A merge is under way in this worktree.";
  host.restartCode.mockResolvedValue({ ...THERE, blocked });
  show();

  expect(await screen.findByText(blocked)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Restart/u })).toBeDisabled();
});

it("says a change made since to the flow is for Run again, not for a restart", () => {
  expect(show()).toHaveTextContent(
    "Changes made since to the flow or its skills are not used: for those, pick “Run again with the modified flow…” once the run is over.",
  );
});

it("warns of each command that still runs in a terminal", async () => {
  host.foregroundCommands.mockResolvedValue({
    commands: ["pnpm dev", "vim"],
  });
  show();

  expect(await screen.findByRole("status")).toHaveTextContent(
    "pnpm dev and vim are still running in the terminals: their files change under them.",
  );
  expect(screen.getByRole("button", { name: /^Restart/u })).toBeEnabled();
});
