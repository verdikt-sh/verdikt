import {
  SHORTCUT_MESSAGE,
  TYPING_READY_MESSAGE,
} from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { CommandMenuContainer } from "~/features/command-menu/command-menu.container";
import { taskListQuery } from "~/lib/host-queries";

const scrollIntoView = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (scrollIntoView === undefined) {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  } else {
    Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoView);
  }
});

async function renderOnceIdle(): Promise<void> {
  const idle = {
    requestIdleCallback: window.requestIdleCallback,
    cancelIdleCallback: window.cancelIdleCallback,
  };
  window.requestIdleCallback = (run) => window.setTimeout(run, 0);
  window.cancelIdleCallback = (handle) => {
    window.clearTimeout(handle);
  };
  onTestFinished(() => {
    Object.assign(window, idle);
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <CommandMenuContainer /> }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const queryClient = new QueryClient();
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(() => router.load());
  await act(async () => {
    await import("~/features/command-menu/components/command-menu");
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  });
}

function fieldHasFocus(): boolean {
  try {
    expect(screen.getByRole("combobox")).toHaveFocus();
    return true;
  } catch {
    return false;
  }
}

it("has the focus in its field as soon as the first ⌘K is handled, once the page was idle", async () => {
  await renderOnceIdle();

  window.dispatchEvent(
    new MessageEvent("message", {
      source: window,
      data: {
        type: SHORTCUT_MESSAGE,
        shortcut: { id: "command-menu", index: 0 },
      },
    }),
  );

  expect(screen.getByRole("combobox")).toHaveFocus();
});

function pressCommandMenu(hold: number): void {
  window.dispatchEvent(
    new MessageEvent("message", {
      source: window,
      data: {
        type: SHORTCUT_MESSAGE,
        shortcut: { id: "command-menu", index: 0, hold },
      },
    }),
  );
}

function readies(): { hold: unknown; fieldFocused: boolean }[] {
  const told: { hold: unknown; fieldFocused: boolean }[] = [];
  const post = vi
    .spyOn(window, "postMessage")
    .mockImplementation((message: unknown) => {
      if (Reflect.get(Object(message), "type") === TYPING_READY_MESSAGE) {
        told.push({
          hold: Reflect.get(Object(message), "hold"),
          fieldFocused: fieldHasFocus(),
        });
      }
    });
  onTestFinished(() => {
    post.mockRestore();
  });
  return told;
}

it("tells the desktop app to replay the keys it held only once its field has the focus, and says nothing as the page mounts", async () => {
  const told = readies();
  await renderOnceIdle();
  expect(told).toEqual([]);

  pressCommandMenu(1);
  await act(async () => {
    await Promise.resolve();
  });

  expect(told).toEqual([{ hold: 1, fieldFocused: true }]);
});

it("names the hold of the menu that closes, then the new one once the field opened again at once has the focus", async () => {
  await renderOnceIdle();
  const told = readies();
  pressCommandMenu(1);
  await act(async () => {
    await Promise.resolve();
  });

  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  pressCommandMenu(2);
  await act(async () => {
    await Promise.resolve();
  });

  expect(told).toEqual([
    { hold: 1, fieldFocused: true },
    { hold: 1, fieldFocused: true },
    { hold: 2, fieldFocused: true },
  ]);
});

it("lays out the key glyphs the app's font lacks in a real key once the page was idle, and leaves none of them in the page", async () => {
  const measured: string[] = [];
  const measure = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function measureKey(this: HTMLElement) {
      if (this.isConnected && this.dataset.slot === "kbd") {
        measured.push(this.textContent);
      }
      return new DOMRect();
    });
  onTestFinished(() => {
    measure.mockRestore();
  });

  await renderOnceIdle();

  expect(measured).toEqual(["⌃⌥⌘⇧↵"]);
  expect(screen.queryByText("⌃⌥⌘⇧↵")).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
