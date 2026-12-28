import type { ScriptRun, TrustQuestion } from "@repo/sdk";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ScriptTrustDialog } from "~/features/task-work/components/script-trust-dialog";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

const RUN: ScriptRun = {
  taskId: "0190a4c0-0000-7000-8000-000000000001",
  script: "launch",
  repoName: "platform",
  worktree: "~/Verdikt/worktrees/platform/fix-the-login",
  file: ".verdikt/launch.sh",
  port: 4310,
  state: { status: "waiting", question: null, runningSince: null, end: null },
  lines: [],
  dropped: 0,
  next: 0,
};

const LAUNCH = "#!/usr/bin/env bash\nset -euo pipefail\npnpm install\n";

function question(over: Partial<TrustQuestion> = {}): TrustQuestion {
  return {
    kind: "first",
    fingerprint: "abc",
    lineCount: 3,
    content: LAUNCH,
    diff: null,
    ...over,
  };
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function open(asked: TrustQuestion, onClose?: () => void) {
  const onTrust = vi.fn();
  const onDecline = vi.fn();
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <ScriptTrustDialog
          run={RUN}
          question={asked}
          onTrust={onTrust}
          onDecline={onDecline}
          {...(onClose === undefined ? {} : { onClose })}
        />
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole("dialog");
  return { onTrust, onDecline };
}

it("asks to run the first script of a repo, with its path, its length and the whole script", async () => {
  await open(question());

  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Run launch.sh from platform?");
  expect(dialog).toHaveTextContent(
    "Verdikt has never run a script of this repository. It runs on this device, with your rights, in the task's worktree.",
  );
  expect(dialog).toHaveTextContent("platform/.verdikt/launch.sh");
  expect(dialog).toHaveTextContent("3 lines");
  expect(await screen.findByText("pnpm install")).toBeInTheDocument();
  expect(dialog).toHaveTextContent(
    "Verdikt asks once per script, and again with the diff as soon as it changes.",
  );
});

it("puts the focus on Don't run, which declines", async () => {
  const { onDecline, onTrust } = await open(question());

  const dontRun = screen.getByRole("button", { name: "Don't run" });
  expect(dontRun).toHaveFocus();
  fireEvent.click(dontRun);

  expect(onDecline).toHaveBeenCalledTimes(1);
  expect(onTrust).not.toHaveBeenCalled();
});

it("declines on Esc, and trusts on ⌘↵ or Trust and run", async () => {
  const { onDecline, onTrust } = await open(question());

  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });
  fireEvent.click(screen.getByRole("button", { name: /Trust and run/u }));

  expect(onDecline).toHaveBeenCalledTimes(1);
  expect(onTrust).toHaveBeenCalledTimes(2);
});

it("declines nothing on Esc where the question can wait", async () => {
  const onClose = vi.fn();
  const { onDecline } = await open(question(), onClose);

  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onDecline).not.toHaveBeenCalled();
});

it("says a script changed since it was trusted, and a new script of a repo it knows", async () => {
  await open(question({ kind: "changed" }));

  expect(screen.getByRole("dialog")).toHaveTextContent(
    "launch.sh changed since you trusted it",
  );
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Verdikt asks again each time the script changes.",
  );
});

it("says Verdikt never ran this script for a new script of a known repo", async () => {
  await open(question({ kind: "new", lineCount: 1, content: "echo\n" }));

  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Verdikt has never run this script. It runs on this device",
  );
  expect(screen.getByRole("dialog")).toHaveTextContent("1 line");
});

it("mounts only the lines it shows of a long script", async () => {
  const long = Array.from({ length: 500 }, (_, n) => `echo ${String(n)}`);

  await open(question({ lineCount: 500, content: `${long.join("\n")}\n` }));

  const shown = screen.getByRole("region", { name: "launch.sh" });
  expect(await screen.findByText("echo 0")).toBeInTheDocument();
  expect(shown).not.toHaveTextContent("echo 499");
  expect(within(shown).getAllByText(/^echo /u).length).toBeLessThan(40);
});

it("shows what changed in a script, numbered on both sides, with the count of added and removed lines", async () => {
  await open(
    question({
      kind: "changed",
      lineCount: 3,
      diff: {
        added: 2,
        removed: 1,
        lines: [
          { change: "same", before: 1, after: 1, text: "#!/bin/sh" },
          { change: "removed", before: 2, after: null, text: "npm install" },
          { change: "added", before: null, after: 2, text: "pnpm install" },
          { change: "added", before: null, after: 3, text: "pnpm db:migrate" },
        ],
      },
    }),
  );

  const changes = screen.getByRole("region", { name: "Changes to launch.sh" });
  expect(screen.getByRole("dialog")).toHaveTextContent("+2 \u22121");
  expect(screen.getByRole("dialog")).not.toHaveTextContent("3 lines");
  expect(changes).toHaveTextContent(
    [
      " 1  1 #!/bin/sh",
      " 2   -npm install",
      "    2+pnpm install",
      "    3+pnpm db:migrate",
    ].join(""),
    { normalizeWhitespace: false },
  );
});

it("keeps answering ⌘↵ and Esc with a script of 500 lines", async () => {
  const long = Array.from({ length: 500 }, (_, n) => `echo ${String(n)}`);
  const { onDecline, onTrust } = await open(
    question({ lineCount: 500, content: `${long.join("\n")}\n` }),
  );

  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

  expect(onTrust).toHaveBeenCalledTimes(1);
  expect(onDecline).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("dialog")).toHaveTextContent("500 lines");
});

it("leads to Settings › Scripts to revoke", async () => {
  await open(question());

  expect(
    screen.getByRole("link", { name: "Revoke in Settings › Scripts" }),
  ).toHaveAttribute("href", "/settings/scripts");
});

it("sizes every line of a diff as code and its line numbers as details, whatever its change", async () => {
  await open(
    question({
      kind: "changed",
      diff: {
        added: 1,
        removed: 1,
        lines: [
          { change: "same", before: 1, after: 1, text: "#!/bin/sh" },
          { change: "removed", before: 2, after: null, text: "npm install" },
          { change: "added", before: null, after: 2, text: "pnpm install" },
        ],
      },
    }),
  );

  const changes = screen.getByRole("region", { name: "Changes to launch.sh" });
  await within(changes).findByText("pnpm install");
  const rows = within(changes).getAllByText(
    (_, element) => element?.hasAttribute("data-change") === true,
  );
  const gutters = within(changes).getAllByText(/^\d+( \d+)?$/u);
  expect(rows).toHaveLength(3);
  expect(gutters).toHaveLength(3);
  for (const row of rows) expect(row).toHaveClass("text-command");
  expect(gutters[0]).toHaveClass("text-detail-muted");
  expect(gutters[1]).toHaveClass("text-detail");
  expect(gutters[2]).toHaveClass("text-detail");
});
