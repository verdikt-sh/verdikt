import { fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { expect, it, vi } from "vitest";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "~/components/ui/dialog";

function OpenDialog({
  onOpenAutoFocus,
}: {
  onOpenAutoFocus?: (event: Event) => void;
}) {
  const cancel = React.useRef<HTMLButtonElement>(null);
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        initialFocus={cancel}
        onOpenAutoFocus={onOpenAutoFocus}
      >
        <DialogTitle>Invite</DialogTitle>
        <DialogDescription>Share the link.</DialogDescription>
        <button type="button">Copy link</button>
        <DialogClose asChild>
          <button ref={cancel} type="button">
            Cancel
          </button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

it("focuses the element its initial focus names when it opens, as the keyboard would", async () => {
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  render(<OpenDialog />);
  const cancel = screen.getByRole("button", { name: "Cancel" });

  await vi.waitFor(() => {
    expect(cancel).toHaveFocus();
  });
  expect(focus).toHaveBeenCalledWith({ focusVisible: true });
  focus.mockRestore();
});

it("lets the caller's own opening focus run first and take over", async () => {
  const onOpenAutoFocus = vi.fn((event: Event) => {
    event.preventDefault();
  });
  render(<OpenDialog onOpenAutoFocus={onOpenAutoFocus} />);

  await vi.waitFor(() => {
    expect(onOpenAutoFocus).toHaveBeenCalledOnce();
  });
  expect(screen.getByRole("button", { name: "Cancel" })).not.toHaveFocus();
});

function veilShown(): HTMLElement {
  return screen.getByText(
    (_content, element) =>
      element?.getAttribute("data-slot") === "dialog-overlay",
  );
}

function CanvasDialog() {
  return (
    <Dialog open>
      <DialogContent
        size="canvas"
        layout="flush"
        showCloseButton={false}
        aria-describedby={undefined}
      >
        <DialogTitle size="canvas">Diagram 2</DialogTitle>
      </DialogContent>
    </Dialog>
  );
}

it("spreads a canvas to a margin of the window, over a darker veil with no blur", () => {
  render(<CanvasDialog />);

  const content = screen.getByRole("dialog", { name: "Diagram 2" });
  expect(content).toHaveAttribute("data-size", "canvas");
  expect(content).toHaveClass("inset-6", "sm:inset-10", "flex-col");
  expect(content).not.toHaveClass("-translate-1/2", "top-1/2", "w-full");
  const veil = veilShown();
  expect(veil).toHaveAttribute("data-size", "canvas");
  expect(veil).toHaveClass("bg-overlay-strong");
  expect(veil).not.toHaveClass(
    "bg-overlay",
    "supports-backdrop-filter:backdrop-blur-xs",
  );
});

it("titles a canvas in the role of an item title", () => {
  render(<CanvasDialog />);

  expect(screen.getByRole("heading", { name: "Diagram 2" })).toHaveClass(
    "text-item-title",
    "truncate",
  );
});

it("keeps the blurred veil of every other dialog", () => {
  render(<OpenDialog />);

  const veil = veilShown();
  expect(veil).toHaveAttribute("data-size", "default");
  expect(veil).toHaveClass(
    "bg-overlay",
    "supports-backdrop-filter:backdrop-blur-xs",
  );
});

it("keeps the blurred veil on a script dialog", () => {
  render(
    <Dialog open>
      <DialogContent size="script" aria-describedby={undefined}>
        <DialogTitle size="script">Setup script</DialogTitle>
      </DialogContent>
    </Dialog>,
  );

  const veil = veilShown();
  expect(veil).toHaveAttribute("data-size", "script");
  expect(veil).toHaveClass(
    "bg-overlay",
    "supports-backdrop-filter:backdrop-blur-xs",
  );
  expect(veil).not.toHaveClass("bg-overlay-strong");
});

it.each([
  ["a toast", { "data-sonner-toaster": "" }, 0],
  ["a popover a toast opened", { "data-slot": "popover-content" }, 0],
  ["anything else", {}, 1],
])("takes a click on %s for what it is", async (_, attributes, closes) => {
  const onOpenChange = vi.fn();
  render(
    <>
      <div {...attributes}>
        <button type="button">Over the dialog</button>
      </div>
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>Invite</DialogTitle>
          <DialogDescription>Share the link.</DialogDescription>
        </DialogContent>
      </Dialog>
    </>,
  );
  await new Promise((listening) => {
    setTimeout(listening, 0);
  });
  const outside = screen.getByText("Over the dialog");
  fireEvent.pointerDown(outside);
  fireEvent.click(outside);

  expect(onOpenChange).toHaveBeenCalledTimes(closes);
});
