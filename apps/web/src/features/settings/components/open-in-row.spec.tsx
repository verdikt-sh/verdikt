import type { CustomCommandItem, OpenInAppItem, OpenInItem } from "@repo/sdk";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { OpenInRow } from "~/features/settings/components/open-in-row";

const ZED: OpenInAppItem = {
  id: "zed",
  kind: "editor",
  name: "Zed",
  hidden: false,
};

const TMUX: CustomCommandItem = {
  id: "c1",
  kind: "command",
  name: "tmux window",
  command: "tmux new-window -c {path}",
};

const HANDLE = {
  "data-reorder-handle": "zed",
  onPointerDown: vi.fn(),
  onKeyDown: vi.fn(),
};

function renderRow(
  props: Partial<React.ComponentProps<typeof OpenInRow>> & { item: OpenInItem },
) {
  const actions = {
    onToggleHidden: vi.fn(),
    onEdit: vi.fn(),
    onRemove: vi.fn(),
  };
  render(
    <TooltipProvider>
      <ul>
        <OpenInRow
          shortcut={null}
          isDefaultEditor={false}
          detected
          platform="darwin"
          dragging={false}
          handle={HANDLE}
          {...actions}
          {...props}
        />
      </ul>
    </TooltipProvider>,
  );
  return actions;
}

it("shows a detected app with its shortcut, the default editor badge and an eye that hides it", () => {
  const { onToggleHidden } = renderRow({
    item: ZED,
    shortcut: "open-in-editor",
    isDefaultEditor: true,
  });
  const row = screen.getByRole("listitem");

  expect(row).toHaveTextContent("Detected on this device");
  expect(within(row).getByText("Default editor")).toBeVisible();
  expect(within(row).getByText("⌘")).toBeVisible();
  expect(within(row).getByText("O")).toBeVisible();
  const eye = within(row).getByRole("button", {
    name: "Show Zed in the menu",
  });
  expect(eye).toHaveAttribute("aria-pressed", "true");
  expect(
    within(row).queryByRole("button", { name: "Remove Zed" }),
  ).not.toBeInTheDocument();

  fireEvent.click(eye);

  expect(onToggleHidden).toHaveBeenCalledOnce();
});

it("says a hidden app is not in the menu", () => {
  renderRow({ item: { ...ZED, hidden: true } });

  expect(screen.getByRole("listitem")).toHaveTextContent(
    "Detected, not in the menu",
  );
  expect(
    screen.getByRole("button", { name: "Show Zed in the menu" }),
  ).toHaveAttribute("aria-pressed", "false");
});

it("claims no detection for an app when the detection failed", () => {
  renderRow({ item: ZED, detected: false });

  expect(screen.getByRole("listitem")).not.toHaveTextContent("Detected");
});

it("says a hidden app is not in the menu, even when the detection failed", () => {
  renderRow({ item: { ...ZED, hidden: true }, detected: false });

  expect(screen.getByRole("listitem")).toHaveTextContent("Not in the menu");
  expect(screen.getByRole("listitem")).not.toHaveTextContent("Detected");
});

it("shows a custom command with its command, to edit or remove, and no eye", () => {
  const { onEdit, onRemove } = renderRow({ item: TMUX });

  expect(screen.getByText("tmux new-window -c {path}")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /in the menu/ }),
  ).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Edit tmux window" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove tmux window" }));

  expect(onEdit).toHaveBeenCalledOnce();
  expect(onRemove).toHaveBeenCalledOnce();
});

it("offers a handle to move the row, by pointer or arrow keys", () => {
  renderRow({ item: ZED });
  const handle = screen.getByRole("button", { name: "Move Zed" });

  expect(handle).toHaveAttribute(
    "title",
    "Drag to reorder, or use the arrow keys",
  );
  fireEvent.keyDown(handle, { key: "ArrowDown" });

  expect(HANDLE.onKeyDown).toHaveBeenCalledOnce();
});

it("marks the handle of the row being dragged", () => {
  renderRow({ item: ZED, dragging: true });

  expect(screen.getByRole("button", { name: "Move Zed" })).toHaveAttribute(
    "data-dragging",
    "true",
  );
});
