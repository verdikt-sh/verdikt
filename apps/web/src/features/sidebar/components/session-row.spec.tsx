import type { Session, Task } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as Component from "~/features/sidebar/components/session-row";
import { taskRowKey } from "~/features/sidebar/lib/row-keys";
import { toTreeRows } from "~/features/sidebar/lib/tree-rows";
import type * as SessionStatuses from "~/hooks/use-session-statuses";

let SessionRow: typeof Component.SessionRow;
let hooks: typeof SessionStatuses;

beforeEach(async () => {
  vi.resetModules();
  ({ SessionRow } = await import("~/features/sidebar/components/session-row"));
  hooks = await import("~/hooks/use-session-statuses");
});

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const SESSION_ID = "0190a4c0-0000-7000-9000-0000000000aa";

type Renaming = {
  renaming: boolean;
  onRename: (title: string) => void;
  onRenameEnd: () => void;
};

type RowOptions = {
  selected?: boolean;
  renaming?: Renaming;
  taskState?: Task["state"];
};

const NOT_RENAMING: Renaming = {
  renaming: false,
  onRename: () => undefined,
  onRenameEnd: () => undefined,
};

function renderRow(
  state: Session["state"],
  {
    selected = false,
    renaming = NOT_RENAMING,
    taskState = "on",
  }: RowOptions = {},
): void {
  const [, , row] = toTreeRows(
    [
      {
        id: TASK_ID,
        title: "Fix the login",
        orgId: null,
        pinned: false,
        pickedUp: null,
        sessions: [
          {
            id: SESSION_ID,
            title: "Write the tests",
            status: "idle",
            markedUnread: false,
            state,
            lastActiveAt: "2026-11-16T10:00:00.000Z",
            conversationMissing: false,
            agent: "claude",
          },
        ],
        repoName: "platform",
        branch: null,
        worktree: {
          kind: "worktree",
          status: "ready",
          path: "/repos/platform",
          failure: null,
        },
        state: taskState,
      },
    ],
    { expanded: new Set([taskRowKey(TASK_ID)]) },
  );
  if (row?.kind !== "session") throw new Error("no session row");
  const rootRoute = createRootRoute({
    component: () => (
      <div role="tree">
        <SessionRow
          row={row}
          selected={selected}
          drop={null}
          menu={false}
          renaming={renaming.renaming}
          onRename={renaming.onRename}
          onRenameEnd={renaming.onRenameEnd}
          onRenamed={() => false}
        />
      </div>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

it("links the row to its session, by its title", async () => {
  renderRow("on");

  const row = await screen.findByRole("treeitem", { name: "Write the tests" });
  expect(within(row).getByRole("link")).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/sessions/${SESSION_ID}`,
  );
  expect(row).not.toHaveAttribute("data-off");
});

it("says a session is off and greys it while it is not selected", async () => {
  renderRow("off");

  const row = await screen.findByRole("treeitem", {
    name: "Write the tests, off",
  });
  expect(row).toHaveAttribute("data-off", "true");
  expect(row).not.toHaveAttribute("data-dim");
});

it("dims the session of a task that is off, in full ink rather than greyed", async () => {
  renderRow("off", { taskState: "off" });

  const row = await screen.findByRole("treeitem", {
    name: "Write the tests, off",
  });
  expect(row).toHaveAttribute("data-dim", "true");
  expect(row).not.toHaveAttribute("data-off");
});

it("shows the status the stream gives the session over the listed one, and its emphasis", async () => {
  renderRow("on");
  const row = await screen.findByRole("treeitem", { name: "Write the tests" });
  expect(within(row).queryByRole("img")).not.toBeInTheDocument();
  const { apply } = renderHook(() => hooks.useSessionStatusActions()).result
    .current;

  act(() => {
    apply([
      {
        sessionId: SESSION_ID,
        status: "working",
        markedUnread: false,
        silent: false,
      },
    ]);
  });
  expect(within(row).getByRole("img", { name: "Working" })).toBeVisible();
  expect(row).not.toHaveAttribute("data-bold");

  act(() => {
    apply([
      {
        sessionId: SESSION_ID,
        status: "unread",
        markedUnread: false,
        silent: false,
      },
    ]);
  });
  expect(within(row).getByRole("img", { name: "Unread" })).toBeVisible();
  expect(row).toHaveAttribute("data-bold", "true");
});

function renameRow() {
  const renaming = {
    renaming: true,
    onRename: vi.fn<(title: string) => void>(),
    onRenameEnd: vi.fn<() => void>(),
  };
  renderRow("on", { selected: true, renaming });
  return renaming;
}

it("turns its title into a focused field that holds it, and keeps the glyph", async () => {
  renderRow("on", {
    selected: true,
    renaming: { ...NOT_RENAMING, renaming: true },
  });

  const row = await screen.findByRole("treeitem", { name: "Write the tests" });
  const field = within(row).getByRole("textbox", { name: "Session title" });
  expect(field).toHaveFocus();
  expect(field).toHaveValue("Write the tests");
  expect(field).toHaveAttribute("maxLength", "120");
  expect(within(row).queryByRole("link")).not.toBeInTheDocument();
});

it("keeps the trimmed title on Enter, then ends the rename", async () => {
  const { onRename, onRenameEnd } = renameRow();
  const field = await screen.findByRole("textbox", { name: "Session title" });

  fireEvent.change(field, { target: { value: "  Safari login  " } });
  fireEvent.keyDown(field, { key: "Enter" });

  expect(onRename).toHaveBeenCalledExactlyOnceWith("Safari login");
  expect(onRenameEnd).toHaveBeenCalledOnce();
});

it("keeps the title when the field loses the focus", async () => {
  const { onRename, onRenameEnd } = renameRow();
  const field = await screen.findByRole("textbox", { name: "Session title" });

  fireEvent.change(field, { target: { value: "Safari login" } });
  fireEvent.blur(field);

  expect(onRename).toHaveBeenCalledExactlyOnceWith("Safari login");
  expect(onRenameEnd).toHaveBeenCalledOnce();
});

it.each([
  ["Escape", "Safari login"],
  ["Enter", "   "],
  ["Enter", "Write the tests"],
])("renames nothing on %s with %j", async (key, value) => {
  const { onRename, onRenameEnd } = renameRow();
  const field = await screen.findByRole("textbox", { name: "Session title" });

  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key });

  expect(onRename).not.toHaveBeenCalled();
  expect(onRenameEnd).toHaveBeenCalledOnce();
});
