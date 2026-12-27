import type { ToolCall, ToolCalls, ToolGroups } from "@repo/sdk";
import { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { renderAt } from "~/__tests__/render-at";
import {
  toolCall,
  toolGroups,
  toolRepoId,
  toolSummary,
} from "~/__tests__/tools";
import { ToolsUsedContainer } from "~/features/tools/tools-used.container";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  changes: null as ReadableStreamDefaultController<object> | null,
  taskCalls: vi.fn<(input: { taskId: string }) => Promise<ToolCalls>>(),
  groups: vi.fn<() => Promise<ToolGroups>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: {
      groups: () => host.groups(),
      taskCalls: (input) => host.taskCalls(input),
      watchTaskCalls: () => Promise.resolve(callChanges() as never),
    },
  });
});

async function* callChanges() {
  const changes = new ReadableStream<object>({
    start: (controller) => {
      host.changes = controller;
    },
  });
  yield* changes;
}

beforeEach(() => {
  host.changes = null;
  host.taskCalls.mockReset();
  host.groups.mockResolvedValue(
    toolGroups({
      website: [toolSummary({ name: "videos/list", trust: "changed" })],
      platform: [
        toolSummary({ name: "videos/list" }),
        toolSummary({ name: "stats/median", trust: "new" }),
      ],
    }),
  );
});

function show(calls: ToolCall[]): void {
  host.taskCalls.mockResolvedValue({ calls });
  const queryClient = new QueryClient();
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [{ id: "one", repoName: "platform", worktree: { status: "ready" } }],
  } as never);
  renderAt({
    path: "/tasks/$taskId",
    at: "/tasks/one",
    queryClient,
    screen: <ToolsUsedContainer />,
  });
}

it("lists the tools of the task with their calls, each a link to the tool of its repo", async () => {
  show([
    toolCall({ name: "videos/list" }),
    toolCall({ name: "stats/median" }),
    toolCall({ name: "videos/list" }),
  ]);
  const used = await screen.findByRole("region", { name: "Tools used" });
  expect(used).toHaveTextContent("Tools used2");
  await waitFor(() => {
    expect(
      within(used)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["stats/medianNew1 call", "videos/list2 calls"]);
  });
  expect(within(used).getByRole("link", { name: /^videos/u })).toHaveAttribute(
    "href",
    `/flows/tools/videos/list?repo=${toolRepoId("platform")}`,
  );
  expect(host.taskCalls).toHaveBeenCalledWith({ taskId: "one" });
});

it("follows the calls, and leads nowhere from a tool only the task has", async () => {
  show([]);
  await waitFor(() => {
    expect(host.taskCalls).toHaveBeenCalled();
    expect(host.changes).not.toBeNull();
  });
  expect(screen.queryByRole("region")).not.toBeInTheDocument();

  host.taskCalls.mockResolvedValue({
    calls: [toolCall({ name: "videos/captions", status: "waiting" })],
  });
  act(() => {
    host.changes?.enqueue({});
  });

  const used = await screen.findByRole("region", { name: "Tools used" });
  expect(used).toHaveTextContent("videos/captionsWaiting");
  expect(within(used).queryByRole("link")).not.toBeInTheDocument();
});
