import { QueryClient } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { renderAt } from "~/__tests__/render-at";
import { RightPanel } from "~/features/shell/components/right-panel";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function panel({
  fullPage = false,
  sidebarFolded = false,
  folded = false,
} = {}) {
  renderAt({
    path: "/",
    queryClient: new QueryClient(),
    screen: (
      <RightPanel
        reading
        fullPage={fullPage}
        sidebarFolded={sidebarFolded}
        folded={folded}
        onHide={vi.fn()}
      >
        <p>plan.md</p>
      </RightPanel>
    ),
  });
  return screen.findByRole("complementary", { name: "Task panel" });
}

it("can be hidden beside the main area", async () => {
  const aside = await panel();

  expect(aside).not.toHaveAttribute("data-full-page");
  expect(
    screen.getByRole("button", { name: "Hide right panel" }),
  ).toBeInTheDocument();
});

it("covers the main area full page, where it can still be hidden", async () => {
  const aside = await panel({ fullPage: true });

  expect(aside).toHaveAttribute("data-full-page");
  expect(screen.getByText("plan.md")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Hide right panel" }),
  ).toBeInTheDocument();
});

it("holds Back and Forward full page while the sidebar, which shows them, is folded", async () => {
  await panel({ fullPage: true, sidebarFolded: true });

  expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Forward" })).toBeInTheDocument();
});

it.each([
  { where: "full page beside the sidebar", fullPage: true },
  { where: "beside the main area", sidebarFolded: true },
])("leaves Back and Forward to the others $where", async (shown) => {
  await panel(shown);

  expect(
    screen.queryByRole("button", { name: "Back" }),
  ).not.toBeInTheDocument();
});

it("leaves the keyboard and assistive technologies out of a folded panel", async () => {
  expect(await panel({ folded: true })).toHaveAttribute("inert");
});

it("stays reachable when open", async () => {
  expect(await panel()).not.toHaveAttribute("inert");
});

it("stays reachable full page, even folded", async () => {
  expect(await panel({ fullPage: true, folded: true })).not.toHaveAttribute(
    "inert",
  );
});

it("clips its content, so a panel folded to 0 px leaves its resizable panel nothing to scroll", async () => {
  expect(await panel({ folded: true })).toHaveClass("overflow-hidden");
});
