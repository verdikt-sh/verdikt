import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { TerminalFind } from "~/features/terminal/components/terminal-find";

type Fired = { id: string; index: number };

const shortcuts = vi.hoisted(() => new Set<(fired: Fired) => void>());

vi.mock("~/lib/host", () => ({
  onShortcut: (listener: (fired: Fired) => void) => {
    shortcuts.add(listener);
    return () => {
      shortcuts.delete(listener);
    };
  },
}));

function press(id: string): void {
  act(() => {
    for (const listener of shortcuts) listener({ id, index: 0 });
  });
}

function setUp() {
  const root = document.createElement("main");
  const field = document.createElement("textarea");
  root.append(field);
  const outside = document.createElement("textarea");
  document.body.append(root, outside);
  const find = vi.fn();
  const stopFind = vi.fn();
  const focusTerminal = vi.fn();
  const view = render(
    <TooltipProvider>
      <TerminalFind
        root={root}
        results={{ current: 2, total: 5 }}
        find={find}
        stopFind={stopFind}
        focusTerminal={focusTerminal}
      />
    </TooltipProvider>,
  );
  return { field, outside, find, stopFind, focusTerminal, view };
}

afterEach(() => {
  document.body.replaceChildren();
});

it("opens a find bar on ⌘F while the terminal has focus, and finds as the user types", async () => {
  const { field, find } = setUp();
  field.focus();

  press("find");
  const input = screen.getByRole("textbox", { name: "Find in terminal" });
  expect(input).toHaveFocus();
  await userEvent.type(input, "ab");

  expect(find).toHaveBeenLastCalledWith("ab", 0);
  expect(screen.getByText("2 of 5")).toBeInTheDocument();
});

it("leaves ⌘F to the reader when the focus is outside the terminal", () => {
  const { outside } = setUp();
  outside.focus();

  press("find");

  expect(screen.queryByRole("search")).not.toBeInTheDocument();
});

it("moves to the next and previous match on ↵ and ⇧↵", async () => {
  const { field, find } = setUp();
  field.focus();
  press("find");
  const input = screen.getByRole("textbox", { name: "Find in terminal" });
  await userEvent.type(input, "x");

  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}");

  expect(find.mock.calls.slice(-2)).toEqual([
    ["x", 1],
    ["x", -1],
  ]);
});

it("clears the matches and gives the focus back to the terminal on Esc", async () => {
  const { field, stopFind, focusTerminal } = setUp();
  field.focus();
  press("find");

  await userEvent.keyboard("{Escape}");

  expect(screen.queryByRole("search")).not.toBeInTheDocument();
  expect(stopFind).toHaveBeenCalledOnce();
  expect(focusTerminal).toHaveBeenCalledOnce();
});
