import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { renderAt } from "~/__tests__/render-at";
import {
  HeaderPortal,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { MainHeader } from "~/features/shell/components/main-header";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

type Folds = { sidebar: boolean; right: boolean };

async function renderHeader(folded: Folds, title?: string) {
  const onShow = vi.fn();
  renderAt({
    path: "/",
    queryClient: new QueryClient(),
    screen: <MainHeader title={title} folded={folded} onShow={onShow} />,
  });
  await screen.findByRole("banner");
  return { onShow };
}

it("names the screen it heads when the screen has a title", async () => {
  await renderHeader({ sidebar: false, right: false }, "New task");

  expect(screen.getByRole("banner")).toHaveTextContent("New task");
});

it("holds what a screen puts in its title and actions slots", async () => {
  render(
    <TooltipProvider>
      <HeaderSlotProvider>
        <MainHeader
          folded={{ sidebar: false, right: false }}
          onShow={vi.fn()}
        />
        <HeaderPortal slot="title">
          <nav aria-label="Breadcrumb">platform / Fix the login</nav>
        </HeaderPortal>
        <HeaderPortal slot="actions">
          <button type="button">More actions</button>
        </HeaderPortal>
      </HeaderSlotProvider>
    </TooltipProvider>,
  );

  const header = screen.getByRole("banner");
  expect(
    await within(header).findByRole("navigation", { name: "Breadcrumb" }),
  ).toHaveTextContent("platform / Fix the login");
  expect(
    within(header).getByRole("button", { name: "More actions" }),
  ).toBeVisible();
});

it("shows no panel button while both panels are open", async () => {
  await renderHeader({ sidebar: false, right: false });

  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("shows the sidebar back from its button once the sidebar is folded", async () => {
  const { onShow } = await renderHeader({ sidebar: true, right: false });

  fireEvent.click(screen.getByRole("button", { name: "Show sidebar" }));

  expect(onShow).toHaveBeenCalledExactlyOnceWith("sidebar");
  expect(
    screen.queryByRole("button", { name: "Show right panel" }),
  ).not.toBeInTheDocument();
});

it("holds Back, Forward and Show sidebar, in that order, once the sidebar is folded", async () => {
  await renderHeader({ sidebar: true, right: false });

  expect(
    screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Back", "Forward", "Show sidebar"]);
});

it("shows the right panel back from its button once the right panel is folded", async () => {
  const { onShow } = await renderHeader({ sidebar: false, right: true });

  fireEvent.click(screen.getByRole("button", { name: "Show right panel" }));

  expect(onShow).toHaveBeenCalledExactlyOnceWith("right");
  expect(
    screen.queryByRole("button", { name: "Show sidebar" }),
  ).not.toBeInTheDocument();
});

it("names the shortcut of a panel button in its tooltip, one key per key cap", async () => {
  await renderHeader({ sidebar: true, right: false });

  act(() => {
    screen.getByRole("button", { name: "Show sidebar" }).focus();
  });

  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip).toHaveTextContent(/^Show sidebar⌘B$/);
});
