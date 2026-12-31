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
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { CommandMenuContainer } from "~/features/command-menu/command-menu.container";
import { taskListQuery } from "~/lib/host-queries";

const chunk = vi.hoisted(() => Promise.withResolvers<void>());

vi.mock(
  "~/features/command-menu/components/command-menu",
  async (importOriginal) => {
    await chunk.promise;
    return importOriginal();
  },
);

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

it("opens on a ⌘K pressed while the menu was still loading, once it has loaded", async () => {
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
  const post = vi.spyOn(window, "postMessage");
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(() => router.load());
  expect(post).not.toHaveBeenCalledWith(
    { type: TYPING_READY_MESSAGE },
    expect.anything(),
  );

  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        data: {
          type: SHORTCUT_MESSAGE,
          shortcut: { id: "command-menu", index: 0 },
        },
      }),
    );
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await act(async () => {
    chunk.resolve();
    await import("~/features/command-menu/components/command-menu");
  });

  expect(
    await screen.findByRole("dialog", { name: "Command menu" }),
  ).toBeInTheDocument();
});
