import type { Session } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as Tooltip from "~/components/ui/tooltip";
import type * as Component from "~/features/task-work/components/session-title";
import type * as SessionStatuses from "~/hooks/use-session-statuses";

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    automation: { list: () => new Promise(() => undefined) },
    server: { get: () => new Promise(() => undefined) },
  });
});

let SessionTitle: typeof Component.SessionTitle;
let TooltipProvider: typeof Tooltip.TooltipProvider;
let hooks: typeof SessionStatuses;

beforeEach(async () => {
  vi.resetModules();
  ({ SessionTitle } =
    await import("~/features/task-work/components/session-title"));
  ({ TooltipProvider } = await import("~/components/ui/tooltip"));
  hooks = await import("~/hooks/use-session-statuses");
});

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const SESSION: Session = {
  id: "0190a4c0-0000-7000-9000-0000000000aa",
  title: "Write the tests",
  status: "failed",
  markedUnread: false,
  state: "off",
  lastActiveAt: "2026-11-16T10:00:00.000Z",
  conversationMissing: false,
  agent: "claude",
};

function renderTitle(session: Session): void {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <SessionTitle
          taskId={TASK_ID}
          taskTitle="Fix the login"
          session={session}
          hooksOff={false}
        />
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

it("shows the listed status of the session beside its title, then the one the stream gives", async () => {
  renderTitle(SESSION);

  expect(
    await screen.findByRole("heading", { name: "Write the tests" }),
  ).toBeVisible();
  expect(screen.getByRole("img", { name: "Failed" })).toBeVisible();

  const { apply } = renderHook(() => hooks.useSessionStatusActions()).result
    .current;
  act(() => {
    apply([
      {
        sessionId: SESSION.id,
        status: "needs-input",
        markedUnread: false,
        silent: false,
      },
    ]);
  });

  expect(screen.getByRole("img", { name: "Needs input" })).toBeVisible();
  expect(screen.queryByRole("img", { name: "Failed" })).not.toBeInTheDocument();
});

it("says No status for a session whose agent took no hook, once the stream tells it", async () => {
  renderTitle({ ...SESSION, status: "idle", state: "on" });
  await screen.findByRole("heading", { name: "Write the tests" });
  expect(screen.queryByText("No status")).not.toBeInTheDocument();

  const { apply } = renderHook(() => hooks.useSessionStatusActions()).result
    .current;
  act(() => {
    apply([
      {
        sessionId: SESSION.id,
        status: "idle",
        markedUnread: false,
        silent: true,
      },
    ]);
  });

  expect(screen.getByText("No status")).toBeVisible();
});
