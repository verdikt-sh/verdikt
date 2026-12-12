import { act, fireEvent, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { ViewSwitch } from "~/features/reader/components/view-switch";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

describe("ViewSwitch", () => {
  it("marks the view on display and asks for the other one", async () => {
    const user = userEvent.setup();
    const onViewChange = vi.fn<(view: "rendered" | "source") => void>();
    render(
      <TooltipProvider>
        <ViewSwitch
          view="rendered"
          onViewChange={onViewChange}
          compact={false}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("group", { name: "View" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rendered" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("button", { name: "Source" })).not.toHaveAttribute(
      "aria-current",
    );
    await user.click(screen.getByRole("button", { name: "Source" }));
    await user.click(screen.getByRole("button", { name: "Rendered" }));
    expect(onViewChange.mock.calls).toEqual([["source"], ["rendered"]]);
  });

  it("is a single source toggle when the header is narrow", async () => {
    const onViewChange = vi.fn<(view: "rendered" | "source") => void>();
    const { rerender } = render(
      <TooltipProvider>
        <ViewSwitch view="rendered" onViewChange={onViewChange} compact />
      </TooltipProvider>,
    );
    const toggle = screen.getByRole("button", { name: "Source" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.queryByRole("group", { name: "View" }),
    ).not.toBeInTheDocument();
    act(() => {
      toggle.focus();
    });
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Show its source",
    );
    fireEvent.click(toggle);
    rerender(
      <TooltipProvider>
        <ViewSwitch view="source" onViewChange={onViewChange} compact />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Source" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Source" }));
    expect(onViewChange.mock.calls).toEqual([["source"], ["rendered"]]);
  });

  it("offers the rendered view back from the source", async () => {
    render(
      <TooltipProvider>
        <ViewSwitch view="source" onViewChange={() => null} compact />
      </TooltipProvider>,
    );
    act(() => {
      screen.getByRole("button", { name: "Source" }).focus();
    });
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Show it rendered",
    );
  });
});
