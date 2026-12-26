import type { OpenInItem } from "@repo/sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import {
  OpenInList,
  type OpenInFormTarget,
} from "~/features/settings/components/open-in-list";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

const ITEMS: OpenInItem[] = [
  { id: "zed", kind: "editor", name: "Zed", hidden: false },
  { id: "finder", kind: "finder", name: "Finder", hidden: false },
  {
    id: "c1",
    kind: "command",
    name: "tmux window",
    command: "tmux new-window -c {path}",
  },
];

function renderList(
  form: OpenInFormTarget | null = null,
  items: OpenInItem[] = ITEMS,
) {
  const handlers = {
    onReorder: vi.fn(),
    onToggleHidden: vi.fn(),
    onRemove: vi.fn(),
    onOpenForm: vi.fn(),
    onCloseForm: vi.fn(),
    onSubmitForm: vi.fn(),
  };
  const view = render(
    <TooltipProvider>
      <OpenInList items={items} platform="darwin" form={form} {...handlers} />
    </TooltipProvider>,
  );
  const rerender = (next: OpenInFormTarget | null) => {
    view.rerender(
      <TooltipProvider>
        <OpenInList items={items} platform="darwin" form={next} {...handlers} />
      </TooltipProvider>,
    );
  };
  return { handlers, rerender };
}

function row(name: string): HTMLElement {
  const found = screen
    .getAllByRole("listitem")
    .find((item) => item.textContent.includes(name));
  if (found === undefined) throw new Error(`no row ${name}`);
  return found;
}

it("lists the items in order, ⌘ O on the first, ⇧ ⌘ O on Finder, the badge on the default editor", () => {
  renderList();

  const list = screen.getByRole("list", { name: "Open in" });
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => within(item).getByRole("button", { name: /^Move/ })),
  ).toHaveLength(3);
  expect(within(row("Zed")).getByText("Default editor")).toBeVisible();
  expect(within(row("Zed")).queryByText("⇧")).not.toBeInTheDocument();
  expect(within(row("Finder")).getByText("⇧")).toBeVisible();
  expect(within(row("tmux window")).queryByText("⌘")).not.toBeInTheDocument();
  expect(
    screen.getByRole("region", { name: "Apps and commands" }),
  ).toHaveTextContent("in the order of the menu");
});

it("says where files open when the menu has no editor", () => {
  renderList(null, [
    { id: "zed", kind: "editor", name: "Zed", hidden: true },
    { id: "finder", kind: "finder", name: "Finder", hidden: false },
  ]);

  expect(
    screen.getByText(/With no editor in the menu, files open in Finder\./u),
  ).toBeVisible();
  expect(screen.queryByText("Default editor")).not.toBeInTheDocument();
});

it("opens the form to add a command, in place of the Add button", () => {
  const { handlers, rerender } = renderList();

  fireEvent.click(screen.getByRole("button", { name: "Add a custom command" }));
  expect(handlers.onOpenForm).toHaveBeenCalledExactlyOnceWith({ kind: "new" });

  rerender({ kind: "new" });

  expect(
    screen.getByRole("form", { name: "Add a custom command" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Add a custom command" }),
  ).not.toBeInTheDocument();

  rerender(null);

  expect(
    screen.getByRole("button", { name: "Add a custom command" }),
  ).toHaveFocus();
});

it("edits a command in place of its row, and gives the focus back to its Edit button", () => {
  const { handlers, rerender } = renderList();

  fireEvent.click(screen.getByRole("button", { name: "Edit tmux window" }));
  expect(handlers.onOpenForm).toHaveBeenCalledExactlyOnceWith({
    kind: "edit",
    id: "c1",
  });

  rerender({ kind: "edit", id: "c1" });
  expect(screen.getByLabelText("Command")).toHaveValue(
    "tmux new-window -c {path}",
  );
  expect(screen.getAllByRole("listitem")).toHaveLength(3);

  rerender(null);

  expect(
    screen.getByRole("button", { name: "Edit tmux window" }),
  ).toHaveFocus();
});

it("removes a command at once, and moves the focus to the handle of the row beside it", () => {
  const { handlers } = renderList();

  fireEvent.click(screen.getByRole("button", { name: "Remove tmux window" }));

  expect(handlers.onRemove).toHaveBeenCalledExactlyOnceWith("c1");
  expect(screen.getByRole("button", { name: "Move Finder" })).toHaveFocus();
});

it("keeps the focus in the list when a command is removed while the add form is open", () => {
  renderList({ kind: "new" });

  fireEvent.click(screen.getByRole("button", { name: "Remove tmux window" }));

  expect(screen.getByRole("button", { name: "Move Finder" })).toHaveFocus();
});

it("moves the default editor badge with the order being dragged", () => {
  renderList();
  expect(within(row("Zed")).getByText("Default editor")).toBeVisible();

  fireEvent.pointerDown(screen.getByRole("button", { name: "Move Zed" }), {
    button: 0,
  });
  act(() => {
    window.dispatchEvent(new MouseEvent("pointermove", { clientY: 10 }));
  });

  expect(
    within(row("Zed")).queryByText("Default editor"),
  ).not.toBeInTheDocument();
  expect(within(row("tmux window")).getByText("Default editor")).toBeVisible();
});

it("asks for a move when an arrow key is pressed on a handle", () => {
  const { handlers } = renderList();

  fireEvent.keyDown(screen.getByRole("button", { name: "Move Finder" }), {
    key: "ArrowUp",
  });

  expect(handlers.onReorder).toHaveBeenCalledExactlyOnceWith([
    ITEMS[1],
    ITEMS[0],
    ITEMS[2],
  ]);
});
