import type { Task, Uncommitted } from "@repo/sdk";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";

import { Button } from "~/components/ui/button";
import { ArchiveConfirmDialog } from "~/features/archive/components/archive-confirm-dialog";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

const TASK: Task = {
  id: "0190a4c0-0000-7000-8000-000000000001",
  title: "Rate limiting on the public API",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "platform",
  branch: "verdikt/rate-limiting",
  worktree: {
    kind: "worktree",
    status: "ready",
    path: "/repo/.verdikt/t1",
    failure: null,
  },
  state: "on",
};

type Shown = {
  task?: Task;
  documents?: number | null;
  uncommitted?: Uncommitted | undefined;
  teardown?: boolean;
  unfinished?: { flows: string[]; lanes: boolean } | null;
};

function Screen({ shown, onConfirm }: { shown: Shown; onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        More
      </Button>
      {open && (
        <ArchiveConfirmDialog
          task={shown.task ?? TASK}
          documents={shown.documents ?? null}
          uncommitted={shown.uncommitted}
          teardown={shown.teardown ?? false}
          unfinished={
            shown.unfinished === undefined
              ? { flows: [], lanes: false }
              : shown.unfinished
          }
          onClose={() => {
            setOpen(false);
          }}
          onConfirm={onConfirm}
        />
      )}
    </>
  );
}

function openDialog(shown: Shown = {}) {
  const onConfirm = vi.fn<() => void>();
  render(<Screen shown={shown} onConfirm={onConfirm} />);
  const opener = screen.getByRole("button", { name: "More" });
  opener.focus();
  fireEvent.click(opener);
  return { onConfirm, opener, dialog: screen.getByRole("dialog") };
}

it("asks to archive the task by its title, says what happens and that the branch is kept", async () => {
  const { dialog } = openDialog({
    documents: 4,
    uncommitted: { kind: "listed", files: [], total: 0 },
  });

  expect(
    screen.getByRole("heading", {
      name: "Archive task “Rate limiting on the public API”?",
    }),
  ).toBeInTheDocument();
  expect(dialog).toHaveTextContent(
    "”?Keeps a copy of its 4 documents and deletes the worktree. The branch verdikt/rate-limiting is kept.",
  );
  expect(within(dialog).getByText("verdikt/rate-limiting")).toHaveClass(
    "font-mono",
    "text-foreground",
  );
  expect(dialog).not.toHaveTextContent("Restore it from Archived");
  expect(dialog).not.toHaveTextContent("uncommitted");
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });
  const archive = screen.getByRole("button", { name: /^Archive/ });
  expect(archive).toHaveAttribute("data-variant", "destructive");
  expect(archive).toBeEnabled();
  expect(within(archive).getByText("⌘")).toHaveAttribute(
    "data-tone",
    "on-destructive",
  );
});

it("says one document in the singular", () => {
  openDialog({ documents: 1 });
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Keeps a copy of its 1 document and",
  );
});

it("leaves the number of documents and of uncommitted files out while they are unknown, and keeps Archive active while git is read", () => {
  const { dialog } = openDialog({ documents: null, uncommitted: undefined });

  expect(dialog).toHaveTextContent(
    "”?Keeps a copy of its documents and deletes the worktree. The branch verdikt/rate-limiting is kept.",
  );
  expect(dialog).not.toHaveTextContent("uncommitted");
  expect(dialog).not.toHaveAttribute("aria-busy");
  expect(screen.getByRole("button", { name: /^Archive/ })).toBeEnabled();
});

const CHECKOUT: Task["worktree"] = {
  kind: "checkout",
  status: "ready",
  path: "/code/platform",
  failure: null,
};

it.each<[string, Task["worktree"], Uncommitted | undefined]>([
  ["while git is read", CHECKOUT, undefined],
  ["when git could not be read", CHECKOUT, { kind: "unknown" }],
  [
    "when its folder was never given to it",
    { ...CHECKOUT, status: "failed", path: null, failure: "interrupted" },
    { kind: "none" },
  ],
])(
  "says the repository's own folder is kept as it is for a checkout task, %s",
  (_case, worktree, uncommitted) => {
    const { dialog } = openDialog({
      task: { ...TASK, worktree },
      documents: 0,
      uncommitted,
    });

    expect(screen.getByRole("paragraph")).toHaveTextContent(
      /^This task works in the folder of platform itself\. The folder, its branch verdikt\/rate-limiting and its uncommitted files are kept as they are\.$/,
    );
    expect(dialog).not.toHaveTextContent("teardown");
    expect(dialog).not.toHaveTextContent("lost");
  },
);

it("says nothing of a branch when the task has none", () => {
  const { dialog } = openDialog({ task: { ...TASK, branch: null } });

  expect(screen.getByRole("paragraph")).toHaveTextContent(
    /^Keeps a copy of its documents and deletes the worktree\.$/,
  );
  expect(dialog).not.toHaveTextContent("is kept");
});

it.each([
  [
    2_310,
    "2,310 uncommitted files are kept, and come back if you restore the task.",
  ],
  [1, "1 uncommitted file is kept, and comes back if you restore the task."],
])(
  "ends the description with how many uncommitted files are kept (%i)",
  (total, sentence) => {
    openDialog({
      uncommitted: {
        kind: "listed",
        files: [
          { path: "package.json", status: "modified", added: 1, removed: 1 },
        ],
        total,
      },
    });

    const description = screen.getByRole("paragraph");
    expect(description).toHaveTextContent(
      `The branch verdikt/rate-limiting is kept. ${sentence}`,
    );
    expect(description).not.toHaveTextContent("lost");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(description).not.toHaveTextContent("package.json");
  },
);

it.each<[string, Uncommitted]>([
  ["everything is committed", { kind: "listed", files: [], total: 0 }],
  ["the task has no worktree", { kind: "none" }],
])("says nothing of uncommitted files when %s", (_case, uncommitted) => {
  const { dialog } = openDialog({ uncommitted });

  expect(screen.getByRole("paragraph")).toHaveTextContent(/is kept\.$/);
  expect(dialog).not.toHaveTextContent(/uncommitted|nothing is lost/i);
});

it("says the uncommitted files are kept, without a number, when they could not be listed", () => {
  openDialog({ uncommitted: { kind: "unknown" } });

  expect(screen.getByRole("paragraph")).toHaveTextContent(
    "is kept. Uncommitted files are kept, and come back if you restore the task.",
  );
});

it("says teardown runs only when the repository has one", () => {
  openDialog({ documents: 2, teardown: true });

  expect(screen.getByRole("paragraph")).toHaveTextContent(
    /^Runs teardown, keeps a copy of its 2 documents and deletes the worktree\./,
  );
});

it.each([
  [
    "Cancel",
    () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    },
  ],
  [
    "Escape",
    () => {
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    },
  ],
])("does nothing on %s and gives the focus back", async (_way, leave) => {
  const { onConfirm, opener } = openDialog();

  leave();

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  await waitFor(() => {
    expect(opener).toHaveFocus();
  });
  expect(onConfirm).not.toHaveBeenCalled();
});

it.each([
  [
    "a click",
    () => {
      fireEvent.click(screen.getByRole("button", { name: /^Archive/ }));
    },
  ],
  [
    "⌘↵",
    () => {
      fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });
    },
  ],
])("confirms on %s", (_way, confirm) => {
  const { onConfirm } = openDialog();

  confirm();

  expect(onConfirm).toHaveBeenCalledOnce();
});

it.each([
  [
    { flows: ["ship"], lanes: false },
    "The flow ship is not finished: it will be stopped, with its sessions.",
  ],
  [
    { flows: ["ship", "plan"], lanes: false },
    "The flows ship, plan are not finished: they will be stopped, with their sessions.",
  ],
  [
    { flows: ["ship"], lanes: true },
    "it will be stopped, with its sessions. The lane worktrees are deleted, with their uncommitted work.",
  ],
  [null, "A flow that is not finished will be stopped, with its sessions."],
])("warns of the flows an archive stops: %j", (unfinished, text) => {
  expect(openDialog({ unfinished }).dialog).toHaveTextContent(text);
});

it("warns of the flow an archive stops for a checkout task too", () => {
  const { dialog } = openDialog({
    task: { ...TASK, worktree: CHECKOUT },
    unfinished: { flows: ["ship"], lanes: false },
  });

  expect(dialog).toHaveTextContent(
    "are kept as they are. The flow ship is not finished: it will be stopped, with its sessions.",
  );
});

it("says nothing of a flow when the task has none unfinished, nor of lanes when a flow has none", () => {
  expect(openDialog().dialog).not.toHaveTextContent(/flow|lane/);
});
