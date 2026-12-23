import type { TaskRun } from "@repo/sdk";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { NewSessionRow } from "~/features/sidebar/components/new-session-row";
import { taskRowKey } from "~/features/sidebar/lib/row-keys";
import { toTreeRows } from "~/features/sidebar/lib/tree-rows";

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const MISSING = "Needs Claude Code, which is not installed on this device.";

type Showing = {
  selected?: boolean;
  disabledReason?: string | null;
  runs?: TaskRun[];
};

function renderRow({
  selected = false,
  disabledReason = null,
  runs = [],
}: Showing = {}) {
  const row = toTreeRows(
    [
      {
        id: TASK_ID,
        title: "Fix the login",
        orgId: null,
        pinned: false,
        pickedUp: null,
        sessions: [],
        repoName: "platform",
        branch: null,
        worktree: {
          kind: "worktree",
          status: "ready",
          path: "/repos/platform",
          failure: null,
        },
        state: "on",
      },
    ],
    { expanded: new Set([taskRowKey(TASK_ID)]), runs },
  ).at(-1);
  if (row?.kind !== "new-session") throw new Error("no New session row");
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <div role="tree">
          <NewSessionRow
            row={row}
            selected={selected}
            disabledReason={disabledReason}
            drop={null}
          />
        </div>
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
}

it("links the row to New session in its task, as the last item of the task's group", async () => {
  renderRow({ selected: true });

  const row = await screen.findByRole("treeitem", { name: "New session" });
  expect(row).toHaveAttribute("aria-level", "2");
  expect(row).toHaveAttribute("aria-setsize", "1");
  expect(row).toHaveAttribute("aria-posinset", "1");
  expect(row).toHaveAttribute("aria-selected", "true");
  expect(row).not.toHaveAttribute("aria-disabled");
  expect(within(row).getByRole("link")).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/new-session`,
  );
});

it("greys the row out, with no link, when Claude Code is missing", async () => {
  renderRow({ disabledReason: MISSING });

  const row = await screen.findByRole("treeitem", { name: "New session" });
  expect(row).toHaveAttribute("aria-disabled", "true");
  expect(within(row).queryByRole("link")).not.toBeInTheDocument();
});

it("says New standalone session in a task that has a flow run, and still links to New session in its task", async () => {
  renderRow({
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
        stepIndex: 0,
        stepCount: 1,
        outputs: [],
        steps: [],
      },
    ],
  });

  const row = await screen.findByRole("treeitem", {
    name: "New standalone session",
  });
  expect(within(row).getByRole("link")).toHaveTextContent(
    "New standalone session",
  );
  expect(within(row).getByRole("link")).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/new-session`,
  );
});
