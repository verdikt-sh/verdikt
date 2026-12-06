import type { CommentThread } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { HeaderComments } from "~/features/reader/components/panel/header-comments";
import { commentThreadsQuery } from "~/lib/host-queries";

const never = vi.hoisted(() => ({
  pending: () => new Promise<never>(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { pending } = never;
  const client = {
    comment: { listThreads: pending, author: pending, listUnread: pending },
    server: { get: pending },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

function threadOf(id: string, resolvedAt: string | null): CommentThread {
  return {
    id,
    taskId: TASK_ID,
    path: "plan.md",
    anchor: { unit: "block", exact: "the plan", prefix: null, suffix: null },
    createdAt: "2026-11-20T10:00:00.000Z",
    resolvedAt,
    comments: [],
  };
}

it("counts the open threads of the document, not the resolved ones", () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(commentThreadsQuery(TASK_ID, "plan.md").queryKey, {
    threads: [
      threadOf("0190a4c0-0000-7000-8000-000000000071", null),
      threadOf("0190a4c0-0000-7000-8000-000000000072", "2026-11-20T11:00:00Z"),
      threadOf("0190a4c0-0000-7000-8000-000000000073", null),
    ],
  });

  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <HeaderComments
          taskId={TASK_ID}
          path="plan.md"
          open={false}
          onOpenChange={vi.fn<(open: boolean) => void>()}
          onHost={vi.fn<(host: HTMLElement | null) => void>()}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  );

  expect(
    screen.getByRole("button", { name: "Comments, 2 open" }),
  ).toHaveTextContent("2");
});
