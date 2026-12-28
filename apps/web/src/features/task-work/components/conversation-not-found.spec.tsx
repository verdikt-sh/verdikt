import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { ConversationNotFound } from "~/features/task-work/components/conversation-not-found";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const MISSING = "Needs Claude Code, which is not installed on this device.";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

const onRetry = vi.fn<() => void>();

function show(disabledReason: string | null, retrying = false) {
  onRetry.mockReset();
  const rootRoute = createRootRoute();
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/",
        component: () => (
          <TooltipProvider>
            <ConversationNotFound
              title="Write the tests"
              agent="Claude Code"
              taskId={TASK_ID}
              disabledReason={disabledReason}
              retrying={retrying}
              onRetry={onRetry}
            />
          </TooltipProvider>
        ),
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/new-session",
        component: () => <p>New session of the task</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
}

it("says the conversation of the session is gone, with no copy to put back, and that the task is untouched", async () => {
  show(null);

  const notice = await screen.findByRole("alert", {
    name: "Conversation not found",
  });
  expect(notice).toHaveTextContent("Conversation not found");
  expect(notice).toHaveTextContent(
    "“Write the tests” cannot resume: Claude Code no longer has this conversation, and Verdikt has no copy of it to put back. The worktree, the branch and the documents of the task are untouched.",
  );
});

it("opens New session for the task from a main button", async () => {
  show(null);

  const link = await screen.findByRole("link", { name: "New session" });
  expect(link).toHaveAttribute("data-variant", "default");
  fireEvent.click(link);

  expect(
    await screen.findByText("New session of the task"),
  ).toBeInTheDocument();
});

it("greys New session out with its reason when Claude Code is missing", async () => {
  show(MISSING);

  const button = await screen.findByRole("button", { name: "New session" });
  expect(button).toHaveAttribute("aria-disabled", "true");
  expect(button).toHaveAttribute("data-variant", "default");
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  act(() => {
    button.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(MISSING);
});

it("checks the conversation again from Retry, beside New session", async () => {
  show(null);

  const retry = await screen.findByRole("button", { name: "Retry" });
  expect(retry).toHaveAttribute("data-variant", "outline");
  fireEvent.click(retry);

  expect(onRetry).toHaveBeenCalledTimes(1);
});

it("greys Retry out while the conversation is being checked, and asks nothing twice", async () => {
  show(null, true);

  const retry = await screen.findByRole("button", { name: "Retry" });
  expect(retry).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(retry);

  expect(onRetry).not.toHaveBeenCalled();
});

it("greys Retry out with its reason when Claude Code is missing", async () => {
  show(MISSING);

  const retry = await screen.findByRole("button", { name: "Retry" });
  expect(retry).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(retry);

  expect(onRetry).not.toHaveBeenCalled();
});
