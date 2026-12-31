import type { AutomationChange, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { archivedAutomation } from "~/__tests__/automations";
import { useAutomationFeed, useShownTaskFeed } from "~/api/automation.queries";
import { archivedAutomationsQuery } from "~/lib/archived-queries";
import { taskListQuery } from "~/lib/host-queries";

const GONE = "0190a4c0-0000-7000-8000-000000000001";
const KEPT = "0190a4c0-0000-7000-8000-000000000002";

type Shown = { taskId: string | null };

type Watching = { signal: AbortSignal };

const host = vi.hoisted(() => ({
  change: Promise.withResolvers<unknown>(),
  shown: new Set<string>(),
}));

vi.mock("~/lib/host", async () => {
  const { untilAborted } = await import("~/__tests__/until-aborted");
  const { fakeHost } = await import("~/__tests__/fake-host");
  async function* watchChanges(_input: unknown, { signal }: Watching) {
    yield await host.change.promise;
    await untilAborted(signal);
  }
  async function* watchShownTask(
    input: { taskId: string },
    { signal }: Watching,
  ) {
    host.shown.add(input.taskId);
    yield input;
    await untilAborted(signal);
    host.shown.delete(input.taskId);
  }
  return fakeHost({
    automation: {
      watchChanges: watchChanges as never,
      watchShownTask: watchShownTask as never,
    },
  });
});

const queries = { client: new QueryClient() };

function listed(id: string): TaskList["tasks"][number] {
  return {
    id,
    title: "Client report · 2026-12-24 08h00m",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "client-reports",
    branch: null,
    worktree: { kind: "worktree", status: "ready", path: "/w", failure: null },
    state: "on",
  };
}

function Provider({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queries.client}>
      {children}
    </QueryClientProvider>
  );
}

beforeEach(() => {
  queries.client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  host.change = Promise.withResolvers();
  host.shown.clear();
});

it("takes the tasks that archived themselves out of the list, and reads the archive again", async () => {
  queries.client.setQueryData(taskListQuery().queryKey, {
    tasks: [listed(GONE), listed(KEPT)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const archived = archivedAutomationsQuery("").queryKey;
  queries.client.setQueryData(archived, {
    search: "",
    automations: [archivedAutomation()],
  });
  renderHook(
    () => {
      useAutomationFeed();
    },
    { wrapper: Provider },
  );
  const change: AutomationChange = {
    automationId: "00000000-0000-4000-8000-000000000001",
    archivedTaskIds: [GONE],
  };

  await act(async () => {
    host.change.resolve(change);
    await host.change.promise;
  });

  await waitFor(() => {
    expect(
      queries.client
        .getQueryData(taskListQuery().queryKey)
        ?.tasks.map(({ id }) => id),
    ).toEqual([KEPT]);
  });
  expect(queries.client.getQueryState(archived)?.isInvalidated).toBe(true);
});

it("tells the host which task the window shows, until it shows another one", async () => {
  const initialProps: Shown = { taskId: GONE };
  const { rerender, unmount } = renderHook(
    ({ taskId }: Shown) => {
      useShownTaskFeed(taskId);
    },
    { wrapper: Provider, initialProps },
  );
  await waitFor(() => {
    expect([...host.shown]).toEqual([GONE]);
  });

  rerender({ taskId: KEPT });
  await waitFor(() => {
    expect([...host.shown]).toEqual([KEPT]);
  });

  rerender({ taskId: null });
  await waitFor(() => {
    expect([...host.shown]).toEqual([]);
  });
  unmount();
});
