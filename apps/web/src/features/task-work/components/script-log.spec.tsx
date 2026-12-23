import type { ScriptLogLine, ScriptRun } from "@repo/sdk";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  ScriptLog,
  scriptRunLogSource,
} from "~/features/task-work/components/script-log";

function run(over: Partial<ScriptRun>): ScriptRun {
  return {
    taskId: "0190a4c0-0000-7000-8000-000000000001",
    script: "launch",
    repoName: "platform",
    worktree: "~/Verdikt/worktrees/platform/fix-the-login",
    file: ".verdikt/launch.sh",
    port: 4310,
    state: { status: "running", question: null, runningSince: null, end: null },
    lines: [],
    dropped: 0,
    next: 0,
    ...over,
  };
}

function line(n: number, text: string): ScriptLogLine {
  return { n, stream: "out", text };
}

function errLine(n: number, text: string): ScriptLogLine {
  return { n, stream: "err", text };
}

function rowOf(text: string): HTMLElement {
  return screen.getByText(text);
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("heads the log with the worktree, its port and the command, in grey, then what the script wrote", async () => {
  render(
    <ScriptLog
      source={scriptRunLogSource(
        run({
          lines: [
            line(0, "Packages: +1284"),
            errLine(1, "+ cp ../.env.local .env.local"),
          ],
          next: 2,
        }),
      )}
    />,
  );

  expect(
    await screen.findByRole("log", { name: "launch log" }),
  ).toBeInTheDocument();
  expect(
    rowOf("~/Verdikt/worktrees/platform/fix-the-login · VERDIKT_PORT=4310"),
  ).toHaveClass("text-muted-foreground");
  expect(rowOf("$ .verdikt/launch.sh")).toHaveClass("text-muted-foreground");
  expect(rowOf("Packages: +1284")).not.toHaveClass("text-muted-foreground");
  expect(rowOf("+ cp ../.env.local .env.local")).toHaveClass(
    "text-muted-foreground",
  );
  expect(rowOf("+ cp ../.env.local .env.local")).not.toHaveClass(
    "text-destructive",
  );
});

it("starts at the command when inset under a step that already names the worktree and its port", async () => {
  render(
    <ScriptLog
      inset
      source={scriptRunLogSource(
        run({ lines: [line(0, "Packages: +1284")], next: 1 }),
      )}
    />,
  );

  const log = await screen.findByRole("log", { name: "launch log" });
  expect(log).toHaveClass("bg-code");
  expect(
    screen.queryByText(
      "~/Verdikt/worktrees/platform/fix-the-login · VERDIKT_PORT=4310",
    ),
  ).not.toBeInTheDocument();
  expect(rowOf("$ .verdikt/launch.sh")).toBeInTheDocument();
  expect(rowOf("Packages: +1284")).toBeInTheDocument();
});

it("turns red, after a failure, the last lines the script wrote to stderr and how it ended", async () => {
  render(
    <ScriptLog
      source={scriptRunLogSource(
        run({
          state: {
            status: "failed",
            question: null,
            runningSince: null,
            end: {
              failure: "exit",
              exitCode: 1,
              signal: null,
              startedAt: "2026-11-15T10:00:00.000Z",
              endedAt: "2026-11-15T10:00:09.200Z",
              pathSeen: null,
            },
          },
          lines: [
            errLine(0, "early warning"),
            line(1, "Starting"),
            errLine(2, "+ docker compose up -d"),
            errLine(3, "Bind failed"),
            errLine(4, "port is already allocated"),
          ],
          next: 5,
        }),
      )}
    />,
  );

  expect(await screen.findByText("Bind failed")).toHaveClass(
    "text-destructive",
  );
  expect(rowOf("port is already allocated")).toHaveClass("text-destructive");
  expect(rowOf("early warning")).not.toHaveClass("text-destructive");
  expect(rowOf("+ docker compose up -d")).toHaveClass("text-muted-foreground");
  expect(rowOf("+ docker compose up -d")).not.toHaveClass("text-destructive");
  expect(rowOf("launch.sh exited with code 1 after 9.2s")).toHaveClass(
    "text-destructive",
  );
});

it("says earlier lines of the log were dropped, and mounts only the lines it shows", async () => {
  const lines = Array.from({ length: 5000 }, (_, index) =>
    line(15_000 + index, `line ${String(15_000 + index)}`),
  );

  render(
    <ScriptLog
      source={scriptRunLogSource(run({ lines, dropped: 15_000, next: 20_000 }))}
    />,
  );

  const log = await screen.findByRole("log");
  expect(within(log).getAllByText(/^line /u).length).toBeLessThan(60);
  expect(log).toHaveTextContent("earlier lines of the log were dropped");
  expect(log).not.toHaveTextContent("line 19999");
});

it("reads a log from any source, with its own ending and no head when it has none", async () => {
  render(
    <ScriptLog
      source={{
        name: "./scripts/check.sh",
        command: "./scripts/check.sh",
        log: {
          lines: [errLine(0, "1 test failed")],
          dropped: 0,
          next: 1,
        },
        head: null,
        ending: { text: "Exited with code 1", tone: "error", details: [] },
        running: false,
      }}
    />,
  );

  expect(
    await screen.findByRole("log", { name: "./scripts/check.sh log" }),
  ).toBeInTheDocument();
  expect(rowOf("$ ./scripts/check.sh")).toHaveClass("text-muted-foreground");
  expect(rowOf("1 test failed")).toHaveClass("text-destructive");
  expect(rowOf("Exited with code 1")).toHaveClass("text-destructive");
});
