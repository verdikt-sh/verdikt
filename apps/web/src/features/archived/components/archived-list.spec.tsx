import type { ArchivedList as Archived } from "@repo/sdk";
import {
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { ArchivedList } from "~/features/archived/components/archived-list";
import type { RowRestore } from "~/features/archived/components/archived-row";
import { archivedRows } from "~/features/archived/lib/archived-rows";
import { ALL_FOLDED } from "~/lib/archived-folds";

const NO_AUTOMATION = {
  automations: { search: "", automations: [] },
  folds: ALL_FOLDED,
};

const ARCHIVED: Archived = {
  tasks: [
    {
      id: "0190a4c0-0000-7000-8000-000000000001",
      title: "Rate card export",
      repoName: "platform",
      flowName: null,
      sessionCount: 2,
      documentCount: 4,
      onCheckout: false,
      archivedAt: "2026-11-12T12:00:00.000Z",
    },
  ],
  sessions: [
    {
      id: "0190a4c0-0000-7000-8000-000000000011",
      title: "Benchmark against staging",
      taskId: "0190a4c0-0000-7000-8000-000000000021",
      taskTitle: "Rate limiting on the public API",
      repoName: "platform",
      archivedAt: "2026-11-14T12:00:00.000Z",
    },
  ],
  flowConversations: [],
  toolConversations: [],
};

function show(restore: RowRestore) {
  render(
    <RouterContextProvider
      router={createRouter({ routeTree: createRootRoute() })}
    >
      <TooltipProvider>
        <ArchivedList
          here={null}
          rows={archivedRows(ARCHIVED, {
            query: "",
            show: "all",
            ...NO_AUTOMATION,
          })}
          restore={restore}
          openAt={0}
          onScrolled={() => undefined}
          onFold={() => undefined}
        />
      </TooltipProvider>
    </RouterContextProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(400);
  }
});

it("lists the tasks then the sessions, each under a labelled heading with its count", () => {
  show({
    blockReason: null,
    underWay: [],
    onRestore: () => undefined,
    onRestoreRun: () => undefined,
  });

  const list = screen.getByRole("list", { name: "Archived" });
  expect(
    within(list).getByRole("heading", { name: "Archived tasks" }),
  ).toHaveTextContent("Tasks 1");
  expect(
    within(list).getByRole("heading", { name: "Archived sessions" }),
  ).toHaveTextContent("Sessions 1");
  const items = within(list).getAllByRole("listitem");
  expect(items.map((item) => item.textContent)).toEqual([
    "Tasks 1",
    expect.stringContaining("Rate card export"),
    "Sessions 1",
    expect.stringContaining("Benchmark against staging"),
  ]);
});

it("opens each row where it is, and keeps Restore out of the link", () => {
  show({
    blockReason: null,
    underWay: [],
    onRestore: () => undefined,
    onRestoreRun: () => undefined,
  });

  const task = screen.getByRole("link", { name: /Rate card export/ });
  const session = screen.getByRole("link", {
    name: /Benchmark against staging/,
  });
  expect(task).toHaveAttribute(
    "href",
    "/archived/tasks/0190a4c0-0000-7000-8000-000000000001",
  );
  expect(session).toHaveAttribute(
    "href",
    "/archived/sessions/0190a4c0-0000-7000-8000-000000000011",
  );
  for (const link of [task, session]) {
    expect(within(link).queryByRole("button")).not.toBeInTheDocument();
  }
});

it("restores the row whose Restore is clicked", () => {
  const onRestore = vi.fn<RowRestore["onRestore"]>();
  show({
    blockReason: null,
    underWay: [],
    onRestore,
    onRestoreRun: () => undefined,
  });

  const [task, session] = screen.getAllByRole("button", { name: "Restore" });
  if (task === undefined || session === undefined) {
    throw new Error("no Restore");
  }
  fireEvent.click(task);
  fireEvent.click(session);

  expect(onRestore.mock.calls).toEqual([
    [expect.objectContaining({ kind: "task", task: ARCHIVED.tasks[0] })],
    [
      expect.objectContaining({
        kind: "session",
        session: ARCHIVED.sessions[0],
      }),
    ],
  ]);
});
