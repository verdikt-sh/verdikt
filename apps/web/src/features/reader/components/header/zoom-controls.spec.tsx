import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { ZoomControls } from "~/features/reader/components/header/zoom-controls";
import { htmlZoom } from "~/features/reader/stores/html-zoom";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

function renderControls(zoomKey: string): void {
  render(
    <TooltipProvider>
      <ZoomControls zoomKey={zoomKey} />
    </TooltipProvider>,
  );
}

it("shows the level, and zooms in, out and back to 100%", async () => {
  const user = userEvent.setup();
  renderControls("task\nbuttons.html");
  expect(screen.getByRole("group", { name: "Zoom" })).toHaveTextContent("100%");

  await user.click(screen.getByRole("button", { name: "Zoom in" }));
  await user.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(screen.getByRole("group", { name: "Zoom" })).toHaveTextContent("125%");

  await user.click(screen.getByRole("button", { name: "Zoom out" }));
  expect(screen.getByRole("group", { name: "Zoom" })).toHaveTextContent("110%");

  await user.click(screen.getByRole("button", { name: /back to 100%/ }));
  expect(htmlZoom.levelOf("task\nbuttons.html")).toBe(1);
});

it("fits the page to the panel's width", async () => {
  const user = userEvent.setup();
  htmlZoom.measured("task\nfit.html", { width: 1600, viewport: 800 });
  renderControls("task\nfit.html");

  await user.click(screen.getByRole("button", { name: "Fit to width" }));

  expect(screen.getByRole("group", { name: "Zoom" })).toHaveTextContent("50%");
});

it("zooms with Cmd + plus, Cmd + minus and Cmd + 0 while a button has the focus", () => {
  renderControls("task\nkeys.html");
  const zoomIn = screen.getByRole("button", { name: "Zoom in" });

  expect(fireEvent.keyDown(zoomIn, { key: "=", metaKey: true })).toBe(false);
  expect(htmlZoom.levelOf("task\nkeys.html")).toBe(1.1);
  fireEvent.keyDown(zoomIn, { key: "-", metaKey: true });
  fireEvent.keyDown(zoomIn, { key: "-", metaKey: true });
  expect(htmlZoom.levelOf("task\nkeys.html")).toBe(0.9);
  fireEvent.keyDown(zoomIn, { key: "0", metaKey: true });
  expect(htmlZoom.levelOf("task\nkeys.html")).toBe(1);
  expect(fireEvent.keyDown(zoomIn, { key: "=" })).toBe(true);
  expect(htmlZoom.levelOf("task\nkeys.html")).toBe(1);
});
