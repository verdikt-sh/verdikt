import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { RightPanel } from "~/features/shell/components/right-panel";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function panel({ fullPage = false, folded = false } = {}) {
  render(
    <TooltipProvider>
      <RightPanel reading fullPage={fullPage} folded={folded} onHide={vi.fn()}>
        <p>plan.md</p>
      </RightPanel>
    </TooltipProvider>,
  );
  return screen.getByRole("complementary", { name: "Task panel" });
}

it("can be hidden beside the main area", () => {
  const aside = panel();

  expect(aside).not.toHaveAttribute("data-full-page");
  expect(
    screen.getByRole("button", { name: "Hide right panel" }),
  ).toBeInTheDocument();
});

it("covers the main area full page, where it can still be hidden", () => {
  const aside = panel({ fullPage: true });

  expect(aside).toHaveAttribute("data-full-page");
  expect(screen.getByText("plan.md")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Hide right panel" }),
  ).toBeInTheDocument();
});

it("leaves the keyboard and assistive technologies out of a folded panel", () => {
  expect(panel({ folded: true })).toHaveAttribute("inert");
});

it("stays reachable when open", () => {
  expect(panel()).not.toHaveAttribute("inert");
});

it("stays reachable full page, even folded", () => {
  expect(panel({ fullPage: true, folded: true })).not.toHaveAttribute("inert");
});

it("clips its content, so a panel folded to 0 px leaves its resizable panel nothing to scroll", () => {
  expect(panel({ folded: true })).toHaveClass("overflow-hidden");
});
