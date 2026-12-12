import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { TaskOpenIn } from "~/components/app-shell/task-open-in";
import { TooltipProvider } from "~/components/ui/tooltip";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const host = vi.hoisted(() => ({
  openTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    openIn: {
      list: () =>
        Promise.resolve({
          items: [
            { id: "zed", kind: "editor", name: "Zed", hidden: true },
            { id: "finder", kind: "finder", name: "Finder", hidden: false },
            {
              id: "terminal",
              kind: "terminal",
              name: "Terminal",
              hidden: false,
            },
          ],
          detected: true,
        }),
      openTask: (input: unknown) => host.openTask(input),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

beforeEach(() => {
  host.openTask.mockReset();
  host.notify.mockReset();
});

function show(): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <TooltipProvider>
          <TaskOpenIn taskId={TASK_ID} />
        </TooltipProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

it("offers the items of the Open in list that are not hidden, and opens the task in the one chosen", async () => {
  host.openTask.mockResolvedValue({ shown: "~/Verdikt/fix-the-login" });
  show();

  const trigger = await screen.findByRole("button", { name: /Open in/u });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  const menu = await screen.findByRole("menu");
  await within(menu).findByRole("menuitem", { name: /Finder/u });

  expect(
    within(menu).queryByRole("menuitem", { name: /Zed/u }),
  ).not.toBeInTheDocument();
  fireEvent.click(within(menu).getByRole("menuitem", { name: /Terminal/u }));

  await vi.waitFor(() => {
    expect(host.openTask).toHaveBeenCalled();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(host.notify).not.toHaveBeenCalled();
  expect(host.openTask).toHaveBeenCalledWith({
    taskId: TASK_ID,
    itemId: "terminal",
  });
});
