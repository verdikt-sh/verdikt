import type { ArchivedSession, ArchivedTask } from "@repo/sdk";
import {
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import {
  ArchivedRow,
  type RowRestore,
} from "~/features/archived/components/archived-row";
import { THIS_DEVICE } from "~/lib/secret-place";

const NOW = new Date("2026-11-15T12:00:00.000Z");

const TASK: ArchivedTask = {
  id: "0190a4c0-0000-7000-8000-000000000001",
  title: "Rate card export",
  repoName: "platform",
  flowName: null,
  sessionCount: 2,
  documentCount: 4,
  onCheckout: false,
  archivedAt: "2026-11-12T12:00:00.000Z",
};

const SESSION: ArchivedSession = {
  id: "0190a4c0-0000-7000-8000-000000000011",
  title: "Benchmark against staging",
  taskId: "0190a4c0-0000-7000-8000-000000000021",
  taskTitle: "Rate limiting on the public API",
  repoName: "platform",
  archivedAt: "2026-10-01T12:00:00.000Z",
};

const RESTORE: RowRestore = {
  blockReason: null,
  underWay: [],
  onRestore: () => undefined,
  onRestoreRun: () => undefined,
};

const HERE = new Set([SESSION.id]);

const NO_CLAUDE = "Needs Claude Code, which is not installed on this device.";

function show(row: React.ReactElement) {
  const router = createRouter({ routeTree: createRootRoute() });
  return render(
    <RouterContextProvider router={router}>
      <TooltipProvider>{row}</TooltipProvider>
    </RouterContextProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ArchivedRow", () => {
  it("shows a task's name, repo, sessions, documents and age", () => {
    show(
      <ArchivedRow
        here={HERE}
        restore={RESTORE}
        row={{ kind: "task", task: TASK, nameMarks: [], contextMarks: [] }}
      />,
    );

    const row = screen.getByRole("listitem");
    expect(row).toHaveTextContent("Rate card export");
    expect(row).toHaveTextContent("platform");
    expect(row).toHaveTextContent("2 sessions · 4 documents");
    expect(screen.getByTitle("Archived")).toHaveTextContent("3d");
  });

  it("puts one session and one document in the singular", () => {
    show(
      <ArchivedRow
        here={HERE}
        restore={RESTORE}
        row={{
          kind: "task",
          task: { ...TASK, flowName: null, sessionCount: 1, documentCount: 1 },
          nameMarks: [],
          contextMarks: [],
        }}
      />,
    );

    expect(screen.getByRole("listitem")).toHaveTextContent(
      "1 session · 1 document",
    );
  });

  it("leaves the documents out while their count is unknown", () => {
    show(
      <ArchivedRow
        here={HERE}
        restore={RESTORE}
        row={{
          kind: "task",
          task: { ...TASK, documentCount: null },
          nameMarks: [],
          contextMarks: [],
        }}
      />,
    );

    const row = screen.getByRole("listitem");
    expect(row).toHaveTextContent("2 sessions");
    expect(row).not.toHaveTextContent("documents");
  });

  it("highlights the matched part of a task's name", () => {
    show(
      <ArchivedRow
        here={HERE}
        restore={RESTORE}
        row={{
          kind: "task",
          task: TASK,
          nameMarks: [[0, 4]],
          contextMarks: [],
        }}
      />,
    );

    expect(screen.getByText("Rate", { selector: "mark" })).toBeInTheDocument();
  });

  it("shows a session in its task, with its conversation kept", () => {
    show(
      <ArchivedRow
        here={HERE}
        restore={RESTORE}
        row={{
          kind: "session",
          session: SESSION,
          nameMarks: [],
          contextMarks: [[0, 4]],
        }}
      />,
    );

    const row = screen.getByRole("listitem");
    expect(row).toHaveTextContent("Benchmark against staging");
    expect(row).toHaveTextContent("in Rate limiting on the public API");
    expect(row).toHaveTextContent("Conversation kept");
    expect(screen.getByText("Rate", { selector: "mark" })).toBeInTheDocument();
    expect(screen.getByTitle("Archived")).toHaveTextContent("1mo");
  });

  it.each([
    { kept: "a conversation this computer lost", here: new Set<string>() },
    { kept: "a conversation it did not check yet", here: null },
  ])("does not call $kept kept, and still opens it", ({ here }) => {
    show(
      <ArchivedRow
        here={here}
        restore={RESTORE}
        row={{
          kind: "session",
          session: SESSION,
          nameMarks: [],
          contextMarks: [],
        }}
      />,
    );

    const row = screen.getByRole("listitem");
    expect(row).not.toHaveTextContent("Conversation kept");
    expect(row.textContent.includes(`Not on ${THIS_DEVICE.device}`)).toBe(
      here !== null,
    );
    expect(screen.getByRole("link")).toBeVisible();
  });

  it("says a task of the checkout goes back to it, with nothing said of a worktree", async () => {
    show(
      <ArchivedRow
        here={HERE}
        restore={RESTORE}
        row={{
          kind: "task",
          task: { ...TASK, onCheckout: true },
          nameMarks: [],
          contextMarks: [],
        }}
      />,
    );

    act(() => {
      screen.getByRole("button", { name: "Restore" }).focus();
    });

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /^Go back to your checkout and resume$/,
    );
  });

  it("restores a task from its Restore button, which says what it does", async () => {
    const onRestore = vi.fn<RowRestore["onRestore"]>();
    show(
      <ArchivedRow
        here={HERE}
        restore={{
          blockReason: null,
          underWay: [],
          onRestore,
          onRestoreRun: () => undefined,
        }}
        row={{ kind: "task", task: TASK, nameMarks: [], contextMarks: [] }}
      />,
    );
    const button = screen.getByRole("button", { name: "Restore" });

    act(() => {
      button.focus();
    });

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /^Recreate the worktree, run launch and resume$/,
    );
    fireEvent.click(button);
    expect(onRestore).toHaveBeenCalledWith({
      kind: "task",
      task: TASK,
      nameMarks: [],
      contextMarks: [],
    });
  });

  it("greys Restore out without Claude Code, gives the reason, and restores nothing", async () => {
    const onRestore = vi.fn<RowRestore["onRestore"]>();
    show(
      <ArchivedRow
        here={HERE}
        restore={{
          blockReason: NO_CLAUDE,
          underWay: [],
          onRestore,
          onRestoreRun: () => undefined,
        }}
        row={{ kind: "task", task: TASK, nameMarks: [], contextMarks: [] }}
      />,
    );
    const button = screen.getByRole("button", { name: "Restore" });

    act(() => {
      button.focus();
    });

    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /^Needs Claude Code, which is not installed on this device\.$/,
    );
    fireEvent.click(button);
    expect(onRestore).not.toHaveBeenCalled();
  });

  it("restores a session from its Restore button, which says what it does", async () => {
    const onRestore = vi.fn<RowRestore["onRestore"]>();
    const row = {
      kind: "session",
      session: SESSION,
      nameMarks: [],
      contextMarks: [],
    } as const;
    show(
      <ArchivedRow
        here={HERE}
        restore={{
          blockReason: null,
          underWay: [],
          onRestore,
          onRestoreRun: () => undefined,
        }}
        row={row}
      />,
    );
    const button = screen.getByRole("button", { name: "Restore" });

    act(() => {
      button.focus();
    });

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /^Put it back under its task and open it$/,
    );
    fireEvent.click(button);
    expect(onRestore).toHaveBeenCalledWith(row);
  });

  it("greys a session's Restore out without Claude Code, and restores nothing", async () => {
    const onRestore = vi.fn<RowRestore["onRestore"]>();
    show(
      <ArchivedRow
        here={HERE}
        restore={{
          blockReason: NO_CLAUDE,
          underWay: [],
          onRestore,
          onRestoreRun: () => undefined,
        }}
        row={{
          kind: "session",
          session: SESSION,
          nameMarks: [],
          contextMarks: [],
        }}
      />,
    );
    const button = screen.getByRole("button", { name: "Restore" });

    act(() => {
      button.focus();
    });

    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /^Needs Claude Code, which is not installed on this device\.$/,
    );
    fireEvent.click(button);
    expect(onRestore).not.toHaveBeenCalled();
  });
});
