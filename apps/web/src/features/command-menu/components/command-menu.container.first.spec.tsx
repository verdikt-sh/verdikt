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
import { act, render, screen } from "@testing-library/react";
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

it("tells the desktop app to replay the keys it held only once its field has the focus", async () => {
  await renderOnceIdle();
  const fieldFocusedWhenReady: boolean[] = [];
  const post = vi
    .spyOn(window, "postMessage")
    .mockImplementation((message: unknown) => {
      if (
        typeof message === "object" &&
        message !== null &&
        "type" in message &&
        message.type === TYPING_READY_MESSAGE
      ) {
        fieldFocusedWhenReady.push(fieldHasFocus());
      }
    });
  onTestFinished(() => {
    post.mockRestore();
  });

  window.dispatchEvent(
    new MessageEvent("message", {
      source: window,
      data: {
        type: SHORTCUT_MESSAGE,
        shortcut: { id: "command-menu", index: 0 },
      },
    }),
  );
  await act(async () => {
    await Promise.resolve();
  });

  expect(fieldFocusedWhenReady).toEqual([true]);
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
