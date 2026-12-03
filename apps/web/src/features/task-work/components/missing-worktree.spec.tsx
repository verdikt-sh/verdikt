import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { MissingWorktree } from "~/features/task-work/components/missing-worktree";
import type { MissingPresence } from "~/lib/missing-worktree";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

const SHOWN = "~/Verdikt/worktrees/platform/fix-the-login";

function missing(branch: MissingPresence["branch"]): MissingPresence {
  return { kind: "missing", shown: SHOWN, branch };
}

const KEPT = missing({
  name: "verdikt/fix-the-login",
  state: "kept",
  base: "main",
});

const GONE = missing({
  name: "verdikt/fix-the-login",
  state: "gone",
  base: "main",
});

function show(
  presence: MissingPresence,
  { blockReason = null }: { blockReason?: string | null } = {},
) {
  const onRestore = vi.fn<(branch: string) => void>();
  render(
    <TooltipProvider>
      <MissingWorktree
        presence={presence}
        repoName="platform"
        blockReason={blockReason}
        onRestore={onRestore}
      />
    </TooltipProvider>,
  );
  return {
    alert: screen.getByRole("alert", { name: "Missing worktree" }),
    onRestore,
  };
}

it.each([
  ["kept", KEPT],
  ["gone", GONE],
])(
  "renders without a React key warning when the branch is %s",
  (_, presence) => {
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    show(presence);

    expect(
      errors.mock.calls.filter((call) =>
        String(call[0]).includes('unique "key"'),
      ),
    ).toEqual([]);
    errors.mockRestore();
  },
);

it("says the worktree is missing, where it was, that its branch is kept, and restores it from the branch", () => {
  const { alert, onRestore } = show(KEPT);

  expect(
    within(alert).getByText("The worktree of this task is missing"),
  ).toBeVisible();
  expect(alert).toHaveTextContent(
    "The folder was deleted or moved outside Verdikt. Restore recreates it at the same path from its branch, puts the documents back, runs launch and resumes the conversation.",
  );
  expect(within(alert).getByText(SHOWN)).toBeVisible();
  expect(within(alert).getByText("Not found")).toBeVisible();
  expect(within(alert).getByText("verdikt/fix-the-login")).toBeVisible();
  expect(within(alert).getByText("Kept, with its commits")).toBeVisible();
  expect(
    within(alert).getByText(
      "Uncommitted changes that were in it are not brought back.",
    ),
  ).toBeVisible();

  fireEvent.click(within(alert).getByRole("button", { name: "Restore" }));

  expect(onRestore).toHaveBeenCalledWith("kept");
});

it("says the branch is gone too, strikes it out, and offers a new worktree on the base", () => {
  const { alert, onRestore } = show(GONE);

  expect(
    within(alert).getByText("The worktree and its branch are gone"),
  ).toBeVisible();
  expect(alert).toHaveTextContent(
    "The folder was deleted outside Verdikt, and the branch no longer exists in platform. Verdikt can start a new worktree on main. The task keeps its documents and its conversation.",
  );
  expect(within(alert).getByRole("deletion")).toHaveTextContent(
    "verdikt/fix-the-login",
  );
  expect(within(alert).getByText("Deleted")).toBeVisible();
  expect(
    within(alert).getByText(
      "Commits that were only on the deleted branch are not brought back.",
    ),
  ).toBeVisible();

  fireEvent.click(
    within(alert).getByRole("button", { name: "New worktree on main" }),
  );

  expect(onRestore).toHaveBeenCalledWith("new-from-base");
});

it("names no state for a branch Verdikt could not read, and restores from it", () => {
  const { alert, onRestore } = show(
    missing({ name: "verdikt/fix-the-login", state: "unknown", base: null }),
  );

  expect(within(alert).getByText("verdikt/fix-the-login")).toBeVisible();
  expect(
    within(alert).queryByText("Kept, with its commits"),
  ).not.toBeInTheDocument();
  expect(within(alert).queryByText("Deleted")).not.toBeInTheDocument();

  fireEvent.click(within(alert).getByRole("button", { name: "Restore" }));

  expect(onRestore).toHaveBeenCalledWith("kept");
});

it("leaves the branch row out when the host knows no branch", () => {
  const { alert } = show(missing(null));

  expect(within(alert).queryByText("Branch")).not.toBeInTheDocument();
  expect(within(alert).getByRole("button", { name: "Restore" })).toBeVisible();
});

it("greys the button out without Claude Code, keeps it focusable, and gives only the reason as its hint", async () => {
  const reason = "Needs Claude Code, which is not installed on this device.";
  const { alert, onRestore } = show(GONE, { blockReason: reason });

  const button = within(alert).getByRole("button", {
    name: "New worktree on main",
  });
  expect(button).toHaveAttribute("aria-disabled", "true");
  expect(button).toBeEnabled();

  fireEvent.click(button);
  expect(onRestore).not.toHaveBeenCalled();

  act(() => {
    button.focus();
  });
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip).toHaveTextContent(reason);
});

it("hints what Restore does", async () => {
  const { alert } = show(KEPT);

  const button = within(alert).getByRole("button", { name: "Restore" });
  act(() => {
    button.focus();
  });

  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "Restore the worktree",
  );
});
