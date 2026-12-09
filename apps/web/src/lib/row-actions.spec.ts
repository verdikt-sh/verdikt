import type { Session, Task, TaskRunning } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import type { OpenInMenu } from "~/lib/open-in-menu";
import {
  canArchive,
  sessionToMark,
  type RowContext,
  rowActions,
} from "~/lib/row-actions";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const OTHER_SESSION_ID = "0190a4c0-0000-7000-9000-000000000002";
const READY: RowContext = {
  agentLaunchBlock: null,
  shownSessionId: null,
  statusOf: (listed) => listed.status,
  runningOf: () => undefined,
  unreadCommentsOf: () => 0,
  surface: "row-menu",
  openIn: null,
};
const BLOCKED: RowContext = {
  ...READY,
  agentLaunchBlock: "Claude Code is not installed",
};
const MARK_UNREAD = {
  id: "mark-unread",
  label: "Mark as unread",
  shortcut: "mark-unread",
  disabled: false,
  detail: "Plan",
};

const OPEN_IN: OpenInMenu = {
  editorShortcutId: "zed",
  editorShortcutName: "Zed",
  editorShortcutKind: "editor",
  finderShortcutId: "finder",
  fileManagerName: "Finder",
  defaultEditorId: "zed",
  defaultEditorName: "Zed",
};

const PALETTE: RowContext = {
  ...READY,
  surface: "command-menu",
  openIn: OPEN_IN,
  shownSessionId: SESSION_ID,
};

const MARK_COMMENTS_READ = {
  id: "mark-comments-read",
  label: "Mark comments as read",
  shortcut: null,
  disabled: true,
  detail: null,
};

const ARCHIVE = {
  id: "archive",
  label: "Archive",
  shortcut: null,
  disabled: false,
  detail: null,
};

function session(change: Partial<Session> = {}): Session {
  return {
    id: SESSION_ID,
    title: "Plan",
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
    ...change,
  };
}

function task(change: Partial<Task> = {}): Task {
  return {
    id: TASK_ID,
    title: "Fix the login",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [session()],
    repoName: "platform",
    branch: null,
    worktree: { status: "ready", path: "/repos/platform", failure: null },
    state: "on",
    ...change,
  };
}

function labels(actions: ReturnType<typeof rowActions>): string[] {
  return actions.map((action) => action.label);
}

function markUnreadOf(
  actions: ReturnType<typeof rowActions>,
): ReturnType<typeof rowActions>[number] | undefined {
  return actions.find((action) => action.id === "mark-unread");
}

function turnOf(running: TaskRunning | undefined): string | undefined {
  return labels(
    rowActions(
      { kind: "task", task: task() },
      { ...READY, runningOf: () => running },
    ),
  )[0];
}

it("offers a task Turn off, Pin, Rename then Archive, in the mockup's order", () => {
  expect(rowActions({ kind: "task", task: task() }, READY)).toEqual([
    {
      id: "turn",
      label: "Turn off",
      shortcut: null,
      disabled: false,
      detail: null,
    },
    { id: "pin", label: "Pin", shortcut: null, disabled: false, detail: null },
    {
      id: "rename",
      label: "Rename",
      shortcut: null,
      disabled: false,
      detail: null,
    },
    MARK_COMMENTS_READ,
    ARCHIVE,
  ]);
});

it("offers Unpin for a pinned task", () => {
  expect(
    labels(rowActions({ kind: "task", task: task({ pinned: true }) }, READY)),
  ).toEqual([
    "Turn off",
    "Unpin",
    "Rename",
    "Mark comments as read",
    "Archive",
  ]);
});

it("offers Turn on for a task that is off", () => {
  expect(
    labels(rowActions({ kind: "task", task: task({ state: "off" }) }, READY)),
  ).toEqual(["Turn on", "Pin", "Rename", "Mark comments as read", "Archive"]);
});

it("offers Mark comments as read on a task row only, greyed out while none is unread", () => {
  const mark = (taskId: string, unread: number) =>
    rowActions(
      { kind: "task", task: task() },
      { ...READY, unreadCommentsOf: (id) => (id === taskId ? unread : 0) },
    ).find((action) => action.id === "mark-comments-read");

  expect(mark(task().id, 3)?.disabled).toBe(false);
  expect(mark(task().id, 0)?.disabled).toBe(true);
  expect(
    rowActions(
      { kind: "task", task: task() },
      { ...READY, surface: "command-menu", unreadCommentsOf: () => 3 },
    ).map((action) => action.id),
  ).not.toContain("mark-comments-read");
  expect(
    rowActions(
      { kind: "session", task: task(), session: session() },
      { ...READY, unreadCommentsOf: () => 3 },
    ).map((action) => action.id),
  ).not.toContain("mark-comments-read");
});

it("offers Resume for a paused task, whose launch is stopped, and Turn off while it runs or before any reading", () => {
  expect(turnOf("stopped")).toBe("Resume");
  expect(turnOf("running")).toBe("Turn off");
  expect(turnOf("ready")).toBe("Turn off");
  expect(turnOf(undefined)).toBe("Turn off");
});

it("offers Turn off next to Resume for a paused task, so its teardown can still run", () => {
  const actions = rowActions(
    { kind: "task", task: task() },
    { ...BLOCKED, runningOf: () => "stopped" },
  );

  expect(actions.slice(0, 2)).toEqual([
    {
      id: "turn",
      label: "Resume",
      shortcut: null,
      disabled: true,
      detail: null,
    },
    {
      id: "turn-off",
      label: "Turn off",
      shortcut: null,
      disabled: false,
      detail: null,
    },
  ]);
  expect(
    labels(
      rowActions(
        { kind: "task", task: task({ state: "off" }) },
        { ...READY, runningOf: () => "stopped" },
      ),
    ),
  ).toEqual(["Turn on", "Pin", "Rename", "Mark comments as read", "Archive"]);
});

it("offers Turn off, not Turn on, for a task whose worktree is being created", () => {
  expect(
    labels(
      rowActions(
        {
          kind: "task",
          task: task({
            worktree: { status: "creating", path: null, failure: null },
          }),
        },
        { ...READY, runningOf: () => "stopped" },
      ),
    ),
  ).toEqual(["Turn off", "Pin", "Rename", "Mark comments as read"]);
});

it("offers a session Turn off, Rename, Mark as unread then Archive session, and no Pin, even in a pinned task", () => {
  expect(
    labels(
      rowActions({ kind: "session", task: task(), session: session() }, READY),
    ),
  ).toEqual(["Turn off", "Rename", "Mark as unread", "Archive session"]);
  expect(
    labels(
      rowActions(
        { kind: "session", task: task({ pinned: true }), session: session() },
        READY,
      ),
    ),
  ).toEqual(["Turn off", "Rename", "Mark as unread", "Archive session"]);
});

it("offers Resume for a session that is off", () => {
  const off = session({ state: "off" });

  expect(
    rowActions({ kind: "session", task: task(), session: off }, READY)[0],
  ).toEqual({
    id: "turn",
    label: "Resume",
    shortcut: null,
    disabled: false,
    detail: null,
  });
});

it("greys Resume out when the session's conversation is missing", () => {
  const lost = session({ state: "off", conversationMissing: true });

  expect(
    rowActions({ kind: "session", task: task(), session: lost }, READY)[0]
      ?.disabled,
  ).toBe(true);
});

it("greys Resume out for a session of a picked-up task its member archived or removed", () => {
  const off = session({ state: "off" });
  for (const memberTaskState of ["archived", "gone"] as const) {
    const ended = task({
      state: "off",
      pickedUp: { memberName: "Léa Moreau", memberTaskState },
    });

    expect(
      rowActions({ kind: "session", task: ended, session: off }, READY)[0],
    ).toMatchObject({ id: "turn", label: "Resume", disabled: true });
  }
});

it("greys Turn on out when the agent cannot start, as the task header does", () => {
  const actions = rowActions(
    { kind: "task", task: task({ state: "off" }) },
    BLOCKED,
  );

  expect(actions[0]).toEqual({
    id: "turn",
    label: "Turn on",
    shortcut: null,
    disabled: true,
    detail: null,
  });
});

it("greys Resume out when the agent cannot start, as the session bar does", () => {
  const off = session({ state: "off" });

  expect(
    rowActions({ kind: "session", task: task(), session: off }, BLOCKED)[0]
      ?.disabled,
  ).toBe(true);
});

it("keeps Turn off, Pin, Rename, both marks and both archives when the agent cannot start", () => {
  const actions = [
    ...rowActions(
      { kind: "task", task: task() },
      { ...BLOCKED, unreadCommentsOf: () => 1 },
    ),
    ...rowActions(
      { kind: "session", task: task(), session: session() },
      BLOCKED,
    ),
  ];

  expect(actions.map((action) => action.disabled)).toEqual([
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
  ]);
});

it.each(["idle", "working", "needs-input", "failed"] as const)(
  "offers Mark as unread on a session that is %s",
  (status) => {
    const target = {
      kind: "session" as const,
      task: task(),
      session: session({ status }),
    };

    expect(rowActions(target, READY).at(-1)?.disabled).toBe(false);
  },
);

it("offers Mark as unread on a session that is off", () => {
  const target = {
    kind: "session" as const,
    task: task(),
    session: session({ state: "off" }),
  };

  expect(rowActions(target, READY).at(-1)?.disabled).toBe(false);
});

it("greys Mark as unread out on a session that already shows as unread, where it would do nothing", () => {
  const target = {
    kind: "session" as const,
    task: task(),
    session: session({ status: "unread" }),
  };

  expect(markUnreadOf(rowActions(target, READY))?.disabled).toBe(true);
});

it("reads the status the session shows, not the one the list was loaded with", () => {
  const target = { kind: "session" as const, task: task(), session: session() };

  expect(
    markUnreadOf(rowActions(target, { ...READY, statusOf: () => "unread" }))
      ?.disabled,
  ).toBe(true);
});

it("offers Mark as unread on a session row only, never on a task row of the sidebar", () => {
  expect(
    markUnreadOf(rowActions({ kind: "task", task: task() }, READY)),
  ).toBeUndefined();
  expect(
    markUnreadOf(
      rowActions(
        { kind: "task", task: task() },
        { ...READY, shownSessionId: SESSION_ID },
      ),
    ),
  ).toBeUndefined();
});

describe("a picked-up task", () => {
  const pickedUp = task({
    pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
  });
  const TURN_OFF = {
    id: "turn-off",
    label: "Turn off",
    shortcut: null,
    disabled: false,
    detail: null,
  };
  const PUT_DOWN = {
    id: "put-down",
    label: "Put down",
    shortcut: null,
    disabled: false,
    detail: null,
  };

  const TURN = {
    id: "turn",
    label: "Turn off",
    shortcut: null,
    disabled: false,
    detail: null,
  };

  it("offers Turn off then Put down on its sidebar row, as a task of mine that is on", () => {
    expect(
      rowActions(
        { kind: "task", task: pickedUp },
        { ...READY, shownSessionId: SESSION_ID },
      ),
    ).toEqual([TURN, MARK_COMMENTS_READ, PUT_DOWN]);
  });

  it("offers Turn on once turned off, greyed out when the agent cannot start", () => {
    const off = task({ ...pickedUp, state: "off" });

    expect(rowActions({ kind: "task", task: off }, READY)).toEqual([
      { ...TURN, label: "Turn on" },
      MARK_COMMENTS_READ,
      PUT_DOWN,
    ]);
    expect(rowActions({ kind: "task", task: off }, BLOCKED)[0]).toEqual({
      ...TURN,
      label: "Turn on",
      disabled: true,
    });
  });

  it("offers Resume and Turn off once its scripts stopped", () => {
    expect(
      rowActions(
        { kind: "task", task: task({ ...pickedUp, sessions: [] }) },
        { ...READY, runningOf: () => "stopped" },
      ),
    ).toEqual([
      { ...TURN, label: "Resume" },
      TURN_OFF,
      MARK_COMMENTS_READ,
      PUT_DOWN,
    ]);
  });

  it("offers no turn once its member archived or removed the task", () => {
    for (const memberTaskState of ["archived", "gone"] as const) {
      const ended = task({
        state: "off",
        pickedUp: { memberName: "Léa Moreau", memberTaskState },
      });

      expect(rowActions({ kind: "task", task: ended }, READY)).toEqual([
        MARK_COMMENTS_READ,
        PUT_DOWN,
      ]);
    }
  });

  it("keeps the command menu's actions, Mark as unread for its session on screen, and adds Put down", () => {
    const actions = rowActions(
      { kind: "task", task: pickedUp },
      { ...PALETTE, shownSessionId: SESSION_ID },
    );
    expect(labels(actions)).toEqual([
      "Open in Zed",
      "Open in Finder",
      "Mark as unread",
      "Copy branch name",
      "Put down",
    ]);
    expect(markUnreadOf(actions)).toMatchObject({
      disabled: false,
      detail: "Plan",
    });
  });

  it("keeps the menu of a session under it", () => {
    expect(
      labels(
        rowActions(
          { kind: "session", task: pickedUp, session: session() },
          READY,
        ),
      ),
    ).toEqual(["Turn off", "Rename", "Mark as unread", "Archive session"]);
  });
});

describe("the session Mark as unread aims at", () => {
  const older = session({
    id: OTHER_SESSION_ID,
    lastActiveAt: "2026-11-16T09:00:00.000Z",
  });
  const newer = session({ lastActiveAt: "2026-11-16T11:00:00.000Z" });
  const both = task({ sessions: [newer, older] });

  it("is the session of a session row", () => {
    expect(
      sessionToMark({ kind: "session", task: both, session: older }, READY),
    ).toBe(older);
  });

  it("is, in the command menu, the session on screen", () => {
    expect(
      sessionToMark(
        { kind: "task", task: both },
        { ...PALETTE, shownSessionId: OTHER_SESSION_ID },
      ),
    ).toBe(older);
  });

  it("is none in the command menu when no session of the task is on screen, nor on a task row", () => {
    expect(
      sessionToMark(
        { kind: "task", task: both },
        { ...PALETTE, shownSessionId: null },
      ),
    ).toBe(null);
    expect(
      sessionToMark(
        { kind: "task", task: both },
        { ...PALETTE, shownSessionId: "0190a4c0-0000-7000-9000-0000000000ff" },
      ),
    ).toBe(null);
    expect(
      sessionToMark(
        { kind: "task", task: both },
        { ...READY, shownSessionId: SESSION_ID },
      ),
    ).toBe(null);
  });
});

describe("in the command menu", () => {
  it("offers the eight actions of the task on screen, in the mockup's order", () => {
    expect(
      rowActions(
        { kind: "task", task: task({ branch: "fix-login" }) },
        PALETTE,
      ),
    ).toEqual([
      {
        id: "open-in",
        label: "Open in Zed",
        shortcut: "open-in-editor",
        disabled: false,
        detail: null,
      },
      {
        id: "open-in-finder",
        label: "Open in Finder",
        shortcut: "open-in-finder",
        disabled: false,
        detail: null,
      },
      {
        id: "turn",
        label: "Turn off",
        shortcut: null,
        disabled: false,
        detail: null,
      },
      {
        id: "pin",
        label: "Pin",
        shortcut: null,
        disabled: false,
        detail: null,
      },
      {
        id: "rename",
        label: "Rename",
        shortcut: null,
        disabled: false,
        detail: null,
      },
      MARK_UNREAD,
      {
        id: "copy-branch",
        label: "Copy branch name",
        shortcut: null,
        disabled: false,
        detail: "fix-login",
      },
      { ...ARCHIVE, label: "Archive…" },
    ]);
  });

  it("greys out Copy branch name for a task with no branch", () => {
    expect(
      rowActions({ kind: "task", task: task() }, PALETTE).find(
        (action) => action.id === "copy-branch",
      )?.disabled,
    ).toBe(true);
  });

  it("greys out both Open in until the list is read, and Open in Finder when no Finder follows the first item", () => {
    const target = { kind: "task" as const, task: task() };
    const unread = rowActions(target, { ...PALETTE, openIn: null });
    const finderFirst = rowActions(target, {
      ...PALETTE,
      openIn: {
        ...OPEN_IN,
        editorShortcutId: "finder",
        editorShortcutName: "Finder",
        editorShortcutKind: "finder",
        finderShortcutId: null,
      },
    });

    expect(unread.slice(0, 2)).toMatchObject([
      { label: "Open in", disabled: true },
      { label: "Open in Finder", disabled: true },
    ]);
    expect(finderFirst.slice(0, 2)).toMatchObject([
      { label: "Open in Finder", disabled: false },
      { label: "Open in Finder", disabled: true },
    ]);
  });

  it("marks only the session on screen as unread, never one the page does not show", () => {
    const target = { kind: "task" as const, task: task() };

    expect(
      rowActions(target, PALETTE).find(({ id }) => id === "mark-unread"),
    ).toMatchObject({ disabled: false, detail: "Plan" });
    expect(
      rowActions(target, { ...PALETTE, shownSessionId: null }).find(
        ({ id }) => id === "mark-unread",
      ),
    ).toMatchObject({ disabled: true, detail: null });
  });
});

describe("Archive", () => {
  it("is offered last on a task whose worktree is ready or failed", () => {
    for (const worktree of [
      { status: "ready" as const, path: "/w", failure: null },
      { status: "failed" as const, path: null, failure: "unknown" as const },
    ]) {
      expect(
        rowActions({ kind: "task", task: task({ worktree }) }, READY).at(-1),
      ).toEqual(ARCHIVE);
    }
  });

  it("is not offered while the worktree is being created, on any surface", () => {
    const creating = task({
      worktree: { status: "creating", path: null, failure: null },
    });

    expect(canArchive(creating)).toBe(false);
    for (const context of [READY, PALETTE]) {
      expect(
        rowActions({ kind: "task", task: creating }, context).map(
          (action) => action.id,
        ),
      ).not.toContain("archive");
    }
  });

  it("is offered last on a session row as Archive session, even while the task's worktree is being created", () => {
    for (const worktree of [
      { status: "ready" as const, path: "/w", failure: null },
      { status: "creating" as const, path: null, failure: null },
    ]) {
      expect(
        rowActions(
          {
            kind: "session",
            task: task({ worktree }),
            session: session({ state: "off" }),
          },
          READY,
        ).at(-1),
      ).toEqual({ ...ARCHIVE, label: "Archive session" });
    }
  });

  it("is not offered for a session in the command menu", () => {
    expect(
      rowActions(
        { kind: "session", task: task(), session: session() },
        PALETTE,
      ).map((action) => action.id),
    ).not.toContain("archive");
  });
});
