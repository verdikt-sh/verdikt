import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { WorktreeMissing } from "~/features/task-view/components/worktree-missing";
import type { RestoreChoice } from "~/lib/missing-worktree";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

const BLOCKED = "Needs Claude Code, which is not installed on this device.";

const RESTORE: RestoreChoice = {
  branch: "kept",
  label: "Restore",
  hint: "Restore the worktree",
};

const NEW_ON_MAIN: RestoreChoice = {
  branch: "new-from-base",
  label: "New worktree on main",
  hint: "New worktree on main",
};

function renderMissing(props: React.ComponentProps<typeof WorktreeMissing>) {
  return render(
    <TooltipProvider>
      <WorktreeMissing {...props} />
    </TooltipProvider>,
  );
}

it("says the worktree is missing and offers the choice, with no tooltip, and restores on a click", async () => {
  const onRestore = vi.fn();
  const { container } = renderMissing({
    choice: RESTORE,
    blockReason: null,
    onRestore,
  });

  expect(container).toHaveTextContent(/^Worktree missingRestore$/);
  const button = screen.getByRole("button", { name: "Restore" });
  expect(button).not.toHaveAttribute("aria-disabled");
  act(() => {
    button.focus();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

  fireEvent.click(button);
  expect(onRestore).toHaveBeenCalledOnce();
});

it("names a new worktree on the base when the branch is gone", () => {
  renderMissing({ choice: NEW_ON_MAIN, blockReason: null, onRestore: vi.fn() });

  expect(
    screen.getByRole("button", { name: "New worktree on main" }),
  ).toBeInTheDocument();
});

it("greys the button out, still focusable, with only the reason in its tooltip, and restores nothing", async () => {
  const onRestore = vi.fn();
  renderMissing({ choice: RESTORE, blockReason: BLOCKED, onRestore });

  const button = screen.getByRole("button", { name: "Restore" });
  act(() => {
    button.focus();
  });

  expect(button).toHaveAttribute("aria-disabled", "true");
  expect(button).toHaveFocus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    /^Needs Claude Code, which is not installed on this device\.$/,
  );
  fireEvent.click(button);
  expect(onRestore).not.toHaveBeenCalled();
});
