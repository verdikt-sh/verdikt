import type { OpenInItem } from "@repo/sdk";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { OpenInButton } from "~/components/open-in-button";
import { TooltipProvider } from "~/components/ui/tooltip";
import { describeMenu } from "~/lib/open-in-menu";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

const ZED: OpenInItem = {
  id: "zed",
  kind: "editor",
  name: "Zed",
  hidden: false,
};
const FINDER: OpenInItem = {
  id: "finder",
  kind: "finder",
  name: "Finder",
  hidden: false,
};
const TERMINAL: OpenInItem = {
  id: "terminal",
  kind: "terminal",
  name: "Terminal",
  hidden: false,
};
const TMUX: OpenInItem = {
  id: "c1",
  kind: "command",
  name: "tmux window",
  command: "tmux new-window -c {path}",
};

function show(
  items: OpenInItem[],
  {
    platform = "darwin",
    onOpen = vi.fn<(item: OpenInItem) => void>(),
  }: {
    platform?: string | null;
    onOpen?: (item: OpenInItem) => void;
  } = {},
) {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <Outlet />
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/",
        component: () => (
          <OpenInButton
            items={items}
            menu={describeMenu(items)}
            onOpen={onOpen}
            platform={platform}
          />
        ),
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/settings/editor",
        component: () => <p>Default editor settings</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  return { onOpen };
}

async function openMenu(): Promise<HTMLElement> {
  const trigger = await screen.findByRole("button", { name: /Open in/u });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  return screen.findByRole("menu");
}

async function nextTasks(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  });
}

async function tooltip(): Promise<HTMLElement> {
  const trigger = await screen.findByRole("button", { name: /Open in/u });
  act(() => {
    trigger.focus();
  });
  return screen.findByRole("tooltip");
}

it("lists the items in their order, then Edit this list", async () => {
  show([TMUX, ZED, FINDER, TERMINAL]);

  const menu = await openMenu();

  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual([
    "tmux window⌘O",
    "Zed",
    "Finder⇧⌘O",
    "Terminal",
    "Edit this list…",
  ]);
});

it("gives ⌘ O alone to Finder when it comes first", async () => {
  show([FINDER, ZED]);

  const menu = await openMenu();

  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual(["Finder⌘O", "Zed", "Edit this list…"]);
});

it("shows no chord outside the desktop shell", async () => {
  show([ZED, FINDER], { platform: null });

  const menu = await openMenu();

  expect(within(menu).getByRole("menuitem", { name: "Zed" })).toHaveTextContent(
    /^Zed$/u,
  );
});

it("opens the item chosen", async () => {
  const { onOpen } = show([ZED, FINDER]);

  const menu = await openMenu();
  fireEvent.click(within(menu).getByRole("menuitem", { name: /Finder/u }));

  expect(onOpen).toHaveBeenCalledWith(FINDER);
});

it("names the first item and its chord in its tooltip", async () => {
  show([ZED, FINDER]);

  const shown = await tooltip();

  expect(shown).toHaveTextContent(/^Open in Zed⌘O$/u);
});

it("says only Open in, with no chord, when no item is shown", async () => {
  show([]);

  const shown = await tooltip();

  expect(shown).toHaveTextContent(/^Open in$/u);
});

it.each([
  ["a click", (link: HTMLElement) => fireEvent.click(link)],
  ["Enter", (link: HTMLElement) => fireEvent.keyDown(link, { key: "Enter" })],
])("leads to Settings › Default editor on %s", async (_case, press) => {
  show([ZED]);

  const menu = await openMenu();
  press(within(menu).getByRole("menuitem", { name: "Edit this list…" }));

  expect(
    await screen.findByText("Default editor settings"),
  ).toBeInTheDocument();
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});

it("keeps its name in a small window, where it shows its icon alone", async () => {
  show([ZED]);

  const trigger = await screen.findByRole("button", { name: "Open in" });

  expect(within(trigger).getByText("Open in")).toHaveClass("max-md:sr-only");
});

it("gives the focus back to its button once an item is chosen", async () => {
  show([ZED, FINDER]);

  const menu = await openMenu();
  fireEvent.click(within(menu).getByRole("menuitem", { name: /Finder/u }));
  await nextTasks();

  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Open in/u })).toHaveFocus();
});

it("closes when its button is pressed again, and keeps the focus on it", async () => {
  show([ZED, FINDER]);
  await openMenu();
  await nextTasks();
  const trigger = screen.getByRole("button", { name: /Open in/u });

  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  await nextTasks();

  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it.each([
  ["Escape", (menu: HTMLElement) => fireEvent.keyDown(menu, { key: "Escape" })],
  [
    "an item chosen",
    (menu: HTMLElement) =>
      fireEvent.click(within(menu).getByRole("menuitem", { name: /Finder/u })),
  ],
])(
  "opens again when its button is pressed while the menu closed by %s is still fading out",
  async (_closedBy, close) => {
    const fading = document.createElement("style");
    fading.textContent =
      '[role="menu"][data-state="open"] { animation-name: enter; } [role="menu"][data-state="closed"] { animation-name: exit; }';
    document.head.append(fading);
    show([ZED, FINDER]);
    const menu = await openMenu();
    await nextTasks();

    close(menu);
    expect(menu).toHaveAttribute("data-state", "closed");
    fireEvent.pointerDown(screen.getByRole("button", { name: /Open in/u }), {
      button: 0,
      ctrlKey: false,
    });
    await nextTasks();
    fading.remove();

    expect(screen.getByRole("menu")).toHaveAttribute("data-state", "open");
  },
);
