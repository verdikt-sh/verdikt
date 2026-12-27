import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { HistoryButtons } from "~/components/app-shell/history-buttons";
import { TooltipProvider } from "~/components/ui/tooltip";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

let navigation: FakeNavigation;

class FakeNavigation extends EventTarget {
  public canGoBack = false;
  public canGoForward = false;

  public moveTo(reach: { back: boolean; forward: boolean }): void {
    this.canGoBack = reach.back;
    this.canGoForward = reach.forward;
    this.dispatchEvent(new Event("currententrychange"));
  }
}

beforeEach(() => {
  navigation = new FakeNavigation();
  vi.stubGlobal("navigation", navigation);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function openAt(entries: string[], initialIndex: number) {
  const rootRoute = createRootRoute({ component: HistoryButtons });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "$place" }),
    ]),
    history: createMemoryHistory({ initialEntries: entries, initialIndex }),
  });
  render(
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>,
  );
  await screen.findByRole("button", { name: "Back" });
  return () => router.state.location.pathname;
}

function button(name: "Back" | "Forward"): HTMLElement {
  return screen.getByRole("button", { name });
}

it("offers neither way at the only place visited", async () => {
  await openAt(["/one"], 0);

  expect(button("Back")).toBeDisabled();
  expect(button("Forward")).toBeDisabled();
});

it("follows what the window can reach, and drops Forward once a new place replaces what was ahead", async () => {
  await openAt(["/one"], 0);

  act(() => {
    navigation.moveTo({ back: true, forward: true });
  });
  expect(button("Back")).toBeEnabled();
  expect(button("Forward")).toBeEnabled();

  act(() => {
    navigation.moveTo({ back: true, forward: false });
  });
  expect(button("Back")).toBeEnabled();
  expect(button("Forward")).toBeDisabled();
});

it("goes to the place before, then to the one after", async () => {
  navigation.moveTo({ back: true, forward: true });
  const pathname = await openAt(["/one", "/two", "/three"], 1);

  await userEvent.click(button("Back"));
  await waitFor(() => {
    expect(pathname()).toBe("/one");
  });
  await userEvent.click(button("Forward"));
  await waitFor(() => {
    expect(pathname()).toBe("/two");
  });
});

it("offers both ways where the browser cannot tell", async () => {
  vi.stubGlobal("navigation", undefined);
  await openAt(["/one"], 0);

  expect(button("Back")).toBeEnabled();
  expect(button("Forward")).toBeEnabled();
});

it.each([
  { name: "Back", shown: /^Back⌘\[$/u },
  { name: "Forward", shown: /^Forward⌘\]$/u },
] as const)("shows the shortcut of $name in its tooltip", async (way) => {
  navigation.moveTo({ back: true, forward: true });
  await openAt(["/one"], 0);

  act(() => {
    button(way.name).focus();
  });

  expect(await screen.findByRole("tooltip")).toHaveTextContent(way.shown);
});
