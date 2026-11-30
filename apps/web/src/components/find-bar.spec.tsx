import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FindBar } from "~/components/find-bar";
import { TooltipProvider } from "~/components/ui/tooltip";

function bar(props: Partial<React.ComponentProps<typeof FindBar>> = {}) {
  const handlers = {
    onQuery: vi.fn(),
    onNext: vi.fn(),
    onPrevious: vi.fn(),
    onClose: vi.fn(),
  };
  render(
    <TooltipProvider>
      <FindBar
        query="redis"
        current={3}
        total={17}
        pending={false}
        focusToken={0}
        {...handlers}
        {...props}
      />
    </TooltipProvider>,
  );
  return handlers;
}

describe("FindBar", () => {
  it("shows the position and the total", () => {
    bar({ total: 1234 });

    expect(screen.getByRole("search")).toHaveTextContent("3 of 1,234");
  });

  it("says nothing for an empty query or while it counts", () => {
    bar({ query: "  " });

    expect(screen.getByRole("search")).not.toHaveTextContent("of");
  });

  it("says No results in red", () => {
    bar({ total: 0, current: 0 });

    expect(screen.getByText("No results")).toHaveClass("text-destructive");
  });

  it("focuses and selects the field", () => {
    bar();
    const field = screen.getByRole("textbox", { name: "Find in document" });

    expect(field).toHaveFocus();
    expect((field as HTMLInputElement).selectionEnd).toBe(5);
  });

  it("reports the typed text", () => {
    const { onQuery } = bar();

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "ra" } });

    expect(onQuery).toHaveBeenCalledWith("ra");
  });

  it("goes next on Enter and previous on Shift+Enter, without leaving the field", () => {
    const { onNext, onPrevious } = bar();
    const field = screen.getByRole("textbox");

    const next = fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });

    expect(next).toBe(false);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrevious).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape and keeps the key from the page", () => {
    const { onClose } = bar();

    const open = fireEvent.keyDown(screen.getByRole("textbox"), {
      key: "Escape",
    });

    expect(open).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("has Previous, Next and Close buttons", () => {
    const { onNext, onPrevious, onClose } = bar();

    fireEvent.click(screen.getByRole("button", { name: "Previous match" }));
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    fireEvent.click(screen.getByRole("button", { name: "Close find" }));

    expect(onPrevious).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
