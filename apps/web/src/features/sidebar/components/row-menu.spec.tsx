import type { Session, SessionStatus, Task } from "@repo/sdk";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useRef, useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { Input } from "~/components/ui/input";
import { RowMenu } from "~/features/sidebar/components/row-menu";
import type { RowMenuPoint } from "~/features/sidebar/stores/sidebar";
import type { MoveRequest, MoveTarget } from "~/hooks/use-move-request";
import type { RunRowAction } from "~/hooks/use-row-actions";
import type { FlowEntry, FlowEntryId } from "~/lib/flow-entries";
import { rowActions, type RowTarget } from "~/lib/row-actions";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

const SESSION: Session = {
  id: "0190a4c0-0000-7000-9000-000000000001",
  title: "Plan",
  status: "idle",
  markedUnread: false,
  state: "off",
  lastActiveAt: "2026-11-16T10:00:00.000Z",
  conversationMissing: false,
  agent: "claude",
};

const TASK: Task = {
  id: "0190a4c0-0000-7000-8000-000000000001",
  title: "Fix the login",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [SESSION],
  repoName: "platform",
  branch: null,
  worktree: {
    kind: "worktree",
    status: "ready",
    path: "/repos/platform",
    failure: null,
  },
  state: "on",
};

const ON_TASK: RowTarget = { kind: "task", task: TASK };
const ON_SESSION: RowTarget = { kind: "session", task: TASK, session: SESSION };

type Aim = {
  menu: RowMenuPoint | null;
  target: RowTarget | null;
  status?: SessionStatus;
  moveTargets?: readonly MoveTarget[];
  flowEntries?: readonly FlowEntry[];
};

const CLOSED: Aim = { menu: null, target: null };
const AT_TASK: Aim = { menu: { key: "task:t", x: 40, y: 80 }, target: ON_TASK };
const AT_SESSION: Aim = {
  menu: { key: "session:t/s", x: 40, y: 108 },
  target: ON_SESSION,
};

type Spies = {
  onRun: RunRowAction<void>;
  onClose: () => void;
  onMove: (request: MoveRequest) => void;
  onFlowEntry: (id: FlowEntryId) => void;
};

function Harness({ aim, spies }: { aim: Aim; spies: Spies }) {
  const field = useRef<HTMLInputElement>(null);
  const [closed, setClosed] = useState<Aim | null>(null);
  const shown = closed === aim ? CLOSED : aim;
  return (
    <>
      <Input aria-label="Terminal" />
      <Input ref={field} aria-label="Row title" />
      <RowMenu
        menu={shown.menu}
        target={shown.target}
        actions={
          shown.target === null
            ? []
            : rowActions(shown.target, {
                agentLaunchBlocks: { any: null, of: () => null },
                shownSessionId: null,
                statusOf: (session) => aim.status ?? session.status,
                unreadCommentsOf: () => 0,
                surface: "row-menu",
                openIn: null,
              })
        }
        onRun={(target, action) => {
          const ran = spies.onRun(target, action);
          if (action === "rename") {
            setTimeout(() => {
              field.current?.focus();
            }, 0);
          }
          return ran;
        }}
        onClose={() => {
          spies.onClose();
          setClosed(aim);
        }}
        moveTargets={aim.moveTargets ?? []}
        onMove={spies.onMove}
        flowEntries={aim.flowEntries ?? []}
        onFlowEntry={spies.onFlowEntry}
      />
    </>
  );
}

function renderMenu(aim: Aim) {
  const spies = {
    onRun: vi
      .fn<Spies["onRun"]>()
      .mockImplementation((_target, action) =>
        action === "rename"
          ? { kind: "renamed", renamed: undefined }
          : { kind: "ran" },
      ),
    onClose: vi.fn<Spies["onClose"]>(),
    onMove: vi.fn<Spies["onMove"]>(),
    onFlowEntry: vi.fn<Spies["onFlowEntry"]>(),
  };
  const view = render(<Harness aim={aim} spies={spies} />);
  return {
    ...spies,
    aimAt: (next: Aim) => {
      view.rerender(<Harness aim={next} spies={spies} />);
    },
  };
}

function itemNames(): string[] {
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
}

it("stays closed until a row is aimed at, then opens with its actions", async () => {
  const { aimAt } = renderMenu(CLOSED);
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();

  aimAt(AT_TASK);

  expect(await screen.findByRole("menu")).toBeInTheDocument();
  expect(itemNames()).toEqual([
    "Turn off",
    "Pin",
    "Rename",
    "Mark comments as read",
    "Archive",
  ]);
  expect(
    screen.getByRole("menuitem", { name: "Mark comments as read" }),
  ).toHaveAttribute("aria-disabled", "true");
});

it("puts Archive last, after a separator, with an archive box", async () => {
  renderMenu(AT_TASK);
  const menu = await screen.findByRole("menu");

  expect(within(menu).getAllByRole("separator")).toHaveLength(1);
  expect(screen.getByRole("menuitem", { name: "Archive" }).innerHTML).toContain(
    'class="lucide lucide-archive"',
  );
});

it("puts Archive session last on a session row, after a separator, with an archive box", async () => {
  renderMenu(AT_SESSION);
  const menu = await screen.findByRole("menu");

  expect(within(menu).getAllByRole("separator")).toHaveLength(1);
  expect(
    screen.getByRole("menuitem", { name: "Archive session" }).innerHTML,
  ).toContain('class="lucide lucide-archive"');
});

it("offers a picked-up task Turn off, then Remove from sidebar after a separator", async () => {
  renderMenu({
    menu: { key: "task:t", x: 40, y: 80 },
    target: {
      kind: "task",
      task: {
        ...TASK,
        pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
      },
    },
  });
  const menu = await screen.findByRole("menu");

  expect(itemNames()).toEqual([
    "Turn off",
    "Mark comments as read",
    "Remove from sidebar",
  ]);
  expect(
    screen.getByRole("menuitem", { name: "Turn off" }),
  ).not.toHaveAttribute("aria-disabled");
  expect(within(menu).getAllByRole("separator")).toHaveLength(1);
  expect(
    screen.getByRole("menuitem", { name: "Remove from sidebar" }).innerHTML,
  ).toContain("lucide-arrow-down-to-line");
});

it("draws Pin with a pin, and Unpin with a crossed-out pin, as the mockup does", async () => {
  const { aimAt } = renderMenu(AT_TASK);
  await screen.findByRole("menu");
  expect(screen.getByRole("menuitem", { name: "Pin" }).innerHTML).toContain(
    'class="lucide lucide-pin"',
  );

  aimAt({
    menu: { key: "task:t", x: 40, y: 90 },
    target: { kind: "task", task: { ...TASK, pinned: true } },
  });

  await waitFor(() => {
    expect(screen.getByRole("menuitem", { name: "Unpin" }).innerHTML).toContain(
      "lucide-pin-off",
    );
  });
});

it("moves to another row when it is aimed at while open", async () => {
  const { aimAt } = renderMenu(AT_TASK);
  await screen.findByRole("menu");

  aimAt(AT_SESSION);

  await waitFor(() => {
    expect(itemNames()).toEqual([
      "Resume",
      "Rename",
      "Mark as unreadU",
      "Archive session",
    ]);
  });
});

it("closes when the sidebar closes it, and opens again on the next row aimed at", async () => {
  const { aimAt } = renderMenu(AT_TASK);
  await screen.findByRole("menu");

  aimAt(CLOSED);

  await waitFor(() => {
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  aimAt(AT_SESSION);

  expect(await screen.findByRole("menu")).toBeInTheDocument();
  expect(itemNames()).toEqual([
    "Resume",
    "Rename",
    "Mark as unreadU",
    "Archive session",
  ]);
});

it("runs the chosen action on its row, then closes", async () => {
  const { onRun, onClose } = renderMenu(AT_TASK);

  fireEvent.click(await screen.findByRole("menuitem", { name: "Turn off" }));

  expect(onRun).toHaveBeenCalledWith(ON_TASK, "turn");
  await waitFor(() => {
    expect(onClose).toHaveBeenCalledOnce();
  });
});

it("closes on Escape without running anything", async () => {
  const { onRun, onClose } = renderMenu(AT_TASK);
  const menu = await screen.findByRole("menu");

  fireEvent.keyDown(menu, { key: "Escape" });

  await waitFor(() => {
    expect(onClose).toHaveBeenCalledOnce();
  });
  expect(onRun).not.toHaveBeenCalled();
});

it("leaves the focus in the rename field Rename opens", async () => {
  const { aimAt } = renderMenu(CLOSED);
  screen.getByRole("textbox", { name: "Terminal" }).focus();
  aimAt(AT_TASK);

  fireEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));

  await waitFor(() => {
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(screen.getByRole("textbox", { name: "Row title" })).toHaveFocus();
});

it("gives the focus back to where it was when it closes otherwise", async () => {
  const { aimAt } = renderMenu(CLOSED);
  const field = screen.getByRole("textbox", { name: "Terminal" });
  field.focus();
  aimAt(AT_TASK);
  const menu = await screen.findByRole("menu");

  fireEvent.keyDown(menu, { key: "Escape" });

  await waitFor(() => {
    expect(field).toHaveFocus();
  });
});

it("draws Mark as unread with a dotted circle and its U key, as the mockup does", async () => {
  renderMenu(AT_SESSION);

  const item = await screen.findByRole("menuitem", { name: /^Mark as unread/ });

  expect(item.innerHTML).toContain("lucide-circle-dot");
  expect(within(item).getByText("U")).toHaveAttribute(
    "data-slot",
    "context-menu-shortcut",
  );
});

it("marks its row unread on U, then closes", async () => {
  const { onRun, onClose } = renderMenu(AT_SESSION);
  const menu = await screen.findByRole("menu");

  fireEvent.keyDown(menu, { key: "u", code: "KeyU" });

  expect(onRun).toHaveBeenCalledExactlyOnceWith(ON_SESSION, "mark-unread");
  await waitFor(() => {
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
  expect(onClose).toHaveBeenCalledOnce();
});

it("stays open on U when the sidebar does not run its action", async () => {
  const { onRun, onClose } = renderMenu({ ...AT_SESSION, status: "unread" });
  onRun.mockReturnValue({ kind: "refused" });
  const menu = await screen.findByRole("menu");
  expect(
    screen.getByRole("menuitem", { name: /^Mark as unread/ }),
  ).toHaveAttribute("data-disabled");

  fireEvent.keyDown(menu, { key: "u", code: "KeyU" });

  expect(onRun).toHaveBeenCalledExactlyOnceWith(ON_SESSION, "mark-unread");
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("menu")).toBeInTheDocument();
});

it("leaves a key no action of the row has to the menu", async () => {
  const { onRun } = renderMenu(AT_SESSION);
  const menu = await screen.findByRole("menu");

  const pressed = fireEvent.keyDown(menu, { key: "r", code: "KeyR" });

  expect(pressed).toBe(true);
  expect(onRun).not.toHaveBeenCalled();
});

it("leaves U held down or with a modifier to the menu", async () => {
  const { onRun } = renderMenu(AT_SESSION);
  const menu = await screen.findByRole("menu");

  fireEvent.keyDown(menu, { key: "u", code: "KeyU", repeat: true });
  fireEvent.keyDown(menu, { key: "u", code: "KeyU", metaKey: true });
  fireEvent.keyDown(menu, { key: "u", code: "KeyU", isComposing: true });

  expect(onRun).not.toHaveBeenCalled();
});

const NORTHWIND = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  name: "Northwind",
};
const CONTOSO = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000002",
  name: "Contoso",
};

it("offers to move a Personal task to the one organisation connected, before Archive", async () => {
  const { onMove, onClose } = renderMenu({
    ...AT_TASK,
    moveTargets: [NORTHWIND],
  });
  await screen.findByRole("menu");

  expect(itemNames()).toEqual([
    "Turn off",
    "Pin",
    "Rename",
    "Mark comments as read",
    "Move to Northwind",
    "Archive",
  ]);

  fireEvent.click(screen.getByRole("menuitem", { name: "Move to Northwind" }));

  expect(onMove).toHaveBeenCalledWith({
    taskId: TASK.id,
    target: NORTHWIND,
    opener: null,
  });
  await waitFor(() => {
    expect(onClose).toHaveBeenCalled();
  });
});

it("offers to move a task of an organisation to Personal, before Archive", async () => {
  const personal = { orgId: null, name: "Personal", from: NORTHWIND } as const;
  const { onMove } = renderMenu({ ...AT_TASK, moveTargets: [personal] });
  await screen.findByRole("menu");

  expect(itemNames().slice(-2)).toEqual(["Move to Personal", "Archive"]);

  fireEvent.click(screen.getByRole("menuitem", { name: "Move to Personal" }));

  expect(onMove).toHaveBeenCalledWith({
    taskId: TASK.id,
    target: personal,
    opener: null,
  });
});

it("offers each organisation in a submenu when there are several", async () => {
  const { onMove } = renderMenu({
    ...AT_TASK,
    moveTargets: [NORTHWIND, CONTOSO],
  });
  await screen.findByRole("menu");

  fireEvent.keyDown(
    screen.getByRole("menuitem", { name: "Move to organization" }),
    { key: "ArrowRight" },
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: "Contoso" }));

  expect(onMove).toHaveBeenCalledWith({
    taskId: TASK.id,
    target: CONTOSO,
    opener: null,
  });
});

it("hands over what had the focus before the menu, for the question to give it back", async () => {
  const { onMove, aimAt } = renderMenu(CLOSED);
  const before = screen.getByRole("textbox", { name: "Terminal" });
  before.focus();

  aimAt({ ...AT_TASK, moveTargets: [NORTHWIND] });
  await screen.findByRole("menu");
  fireEvent.click(screen.getByRole("menuitem", { name: "Move to Northwind" }));

  expect(onMove).toHaveBeenCalledWith({
    taskId: TASK.id,
    target: NORTHWIND,
    opener: before,
  });
});

it("offers no move on a session row", async () => {
  renderMenu({ ...AT_SESSION, moveTargets: [NORTHWIND] });
  await screen.findByRole("menu");

  expect(
    screen.queryByRole("menuitem", { name: /^Move to/u }),
  ).not.toBeInTheDocument();
});

it("puts a task's flow entries after a separator, before Archive, without icons", async () => {
  const { onFlowEntry, onClose } = renderMenu({
    ...AT_TASK,
    flowEntries: [
      {
        id: "next-step",
        label: "Next step: /open-pr",
        shortcut: "next-flow-step",
        link: null,
      },
      {
        id: "open-graph",
        label: "Open flow graph",
        shortcut: "toggle-flow-graph",
        link: null,
      },
    ],
  });
  const menu = await screen.findByRole("menu");

  expect(itemNames()).toEqual([
    "Turn off",
    "Pin",
    "Rename",
    "Mark comments as read",
    "Next step: /open-pr⌥⌘↵",
    "Open flow graph⌥⌘G",
    "Archive",
  ]);
  expect(within(menu).getAllByRole("separator")).toHaveLength(2);
  expect(
    screen.getByRole("menuitem", { name: /^Open flow graph/u }).innerHTML,
  ).not.toContain("lucide");

  fireEvent.click(screen.getByRole("menuitem", { name: /^Next step/u }));

  expect(onFlowEntry).toHaveBeenCalledExactlyOnceWith("next-step");
  await waitFor(() => {
    expect(onClose).toHaveBeenCalled();
  });
});

it("puts a step's entries after a separator, before Archive session", async () => {
  renderMenu({
    ...AT_SESSION,
    flowEntries: [
      {
        id: "rerun-step",
        label: "Run this step again",
        shortcut: null,
        link: null,
      },
      {
        id: "show-in-graph",
        label: "Show in the graph",
        shortcut: null,
        link: null,
      },
    ],
  });
  await screen.findByRole("menu");

  expect(itemNames().slice(-3)).toEqual([
    "Run this step again",
    "Show in the graph",
    "Archive session",
  ]);
});
