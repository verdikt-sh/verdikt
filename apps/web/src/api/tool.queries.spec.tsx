import type { LastToolCalls, ToolGroups } from "@repo/sdk";
import type {
  NotificationPlaces,
  SentNotification,
} from "@repo/sdk/notification";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  notificationPlaces,
  notifierTool,
  sentNotification,
} from "~/__tests__/notifiers";
import {
  toolCall,
  toolGroups,
  toolRepoId,
  toolSummary,
} from "~/__tests__/tools";
import {
  useNotificationPlaces,
  useSentNotifications,
} from "~/api/notification.queries";
import { useRemoveTool } from "~/api/tool.mutations";
import {
  useLastToolRuns,
  useToolFeeds,
  useToolGroups,
} from "~/api/tool.queries";
import { toolKeyOf } from "~/lib/tool-ref";

const host = vi.hoisted(() => ({
  groups: vi.fn<() => Promise<ToolGroups>>(),
  watchCatalog: vi.fn<() => Promise<AsyncGenerator<Record<string, never>>>>(),
  lastCalls: vi.fn<() => Promise<LastToolCalls>>(),
  watchCalls: vi.fn<() => Promise<AsyncGenerator<Record<string, never>>>>(),
  remove: vi.fn<(input: unknown) => Promise<null>>(),
  places: vi.fn<() => Promise<NotificationPlaces>>(),
  sent: vi.fn<() => Promise<{ sent: SentNotification[] }>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: {
      groups: () => host.groups(),
      watchCatalog: () => host.watchCatalog() as never,
      lastCalls: () => host.lastCalls(),
      watchCalls: () => host.watchCalls() as never,
      remove: (input) => host.remove(input),
    },
    notification: { places: () => host.places(), sent: () => host.sent() },
  });
});

const NOTES = toolSummary({ name: "notes" });

const DEPLOY = toolSummary({ name: "deploy" });

const DELETION = {
  repoId: toolRepoId("platform"),
  name: "notes",
  file: NOTES.file,
};

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.watchCatalog.mockReturnValue(new Promise(() => undefined));
  host.watchCalls.mockReturnValue(new Promise(() => undefined));
});

function wrapper({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function namesOf(groups: ToolGroups | null): string[] | undefined {
  return groups?.groups.flatMap(({ tools }) => tools.map(({ name }) => name));
}

it("reads the tools again when the host says their files changed", async () => {
  const change = Promise.withResolvers<Record<string, never>>();
  async function* changes() {
    yield await change.promise;
    await new Promise(() => undefined);
  }
  host.watchCatalog.mockResolvedValue(changes());
  host.groups.mockResolvedValue(toolGroups({ platform: [NOTES] }));
  const { result } = renderHook(
    () => {
      useToolFeeds();
      return useToolGroups().groups;
    },
    { wrapper },
  );
  await waitFor(() => {
    expect(namesOf(result.current)).toEqual(["notes"]);
  });

  host.groups.mockResolvedValue(toolGroups({ platform: [NOTES, DEPLOY] }));
  act(() => {
    change.resolve({});
  });

  await waitFor(() => {
    expect(namesOf(result.current)).toEqual(["notes", "deploy"]);
  });
});

it("reads when each tool last ran again when the host says one ran", async () => {
  const change = Promise.withResolvers<Record<string, never>>();
  async function* changes() {
    yield await change.promise;
    await new Promise(() => undefined);
  }
  host.watchCalls.mockResolvedValue(changes());
  host.lastCalls.mockResolvedValue({ calls: [] });
  const { result } = renderHook(
    () => {
      useToolFeeds();
      return useLastToolRuns();
    },
    { wrapper },
  );
  await waitFor(() => {
    expect(host.lastCalls).toHaveBeenCalledOnce();
  });

  const startedAt = "2026-12-01T10:00:00.000Z";
  const repoId = toolRepoId("platform");
  host.lastCalls.mockResolvedValue({
    calls: [{ repoId, call: toolCall({ name: "notes", startedAt }) }],
  });
  act(() => {
    change.resolve({});
  });

  await waitFor(() => {
    expect(result.current.get(toolKeyOf({ repoId, name: "notes" }))).toBe(
      startedAt,
    );
  });
});

function renderRemoval() {
  return renderHook(
    () => ({ groups: useToolGroups().groups, remove: useRemoveTool() }),
    { wrapper },
  );
}

it("takes a deleted tool off the list at once, and puts it back when the host refuses", async () => {
  host.groups.mockResolvedValue(
    toolGroups({ platform: [NOTES, DEPLOY], website: [NOTES] }),
  );
  const answer = Promise.withResolvers<null>();
  host.remove.mockReturnValue(answer.promise);
  const { result } = renderRemoval();
  await waitFor(() => {
    expect(result.current.groups).not.toBeNull();
  });

  act(() => {
    result.current.remove.mutate(DELETION);
  });

  await waitFor(() => {
    expect(namesOf(result.current.groups)).toEqual(["deploy", "notes"]);
  });
  act(() => {
    answer.reject(new Error("refused"));
  });
  await waitFor(() => {
    expect(namesOf(result.current.groups)).toEqual([
      "notes",
      "deploy",
      "notes",
    ]);
  });
});

it("keeps a name two files share, since the other file is still a tool", async () => {
  const twice = toolSummary({
    name: "notes",
    problem: {
      reason: "Two files make the same tool.",
      line: null,
      files: [".verdikt/tools/notes.sh", ".verdikt/tools/notes.py"],
    },
  });
  host.groups.mockResolvedValue(toolGroups({ platform: [twice] }));
  host.remove.mockReturnValue(new Promise(() => undefined));
  const { result } = renderRemoval();
  await waitFor(() => {
    expect(result.current.groups).not.toBeNull();
  });

  act(() => {
    result.current.remove.mutate(DELETION);
  });

  await waitFor(() => {
    expect(host.remove).toHaveBeenCalledWith(DELETION);
  });
  expect(namesOf(result.current.groups)).toEqual(["notes"]);
});

it("reads what a notifier tool sent again, with its last failure, when a call moves", async () => {
  const change = Promise.withResolvers<Record<string, never>>();
  async function* changes() {
    yield await change.promise;
    await new Promise(() => undefined);
  }
  host.watchCalls.mockResolvedValue(changes());
  host.places.mockResolvedValue(
    notificationPlaces({ tools: [notifierTool()] }),
  );
  host.sent.mockResolvedValue({
    sent: [sentNotification({ callId: "1", outcome: "waiting" })],
  });
  const { result } = renderHook(
    () => {
      useToolFeeds();
      return {
        places: useNotificationPlaces().data,
        sent: useSentNotifications("phone/notify").data,
      };
    },
    { wrapper },
  );
  await waitFor(() => {
    expect(result.current.sent?.[0]?.outcome).toBe("waiting");
    expect(result.current.places?.tools[0]?.lastFailure).toBeNull();
  });

  host.places.mockResolvedValue(
    notificationPlaces({
      tools: [
        notifierTool({
          lastFailure: {
            at: "2026-12-01T10:00:00.000Z",
            reason: "refused",
            isTest: false,
          },
        }),
      ],
    }),
  );
  host.sent.mockResolvedValue({
    sent: [sentNotification({ callId: "1", outcome: "failed" })],
  });
  act(() => {
    change.resolve({});
  });

  await waitFor(() => {
    expect(result.current.sent?.[0]?.outcome).toBe("failed");
    expect(result.current.places?.tools[0]?.lastFailure?.reason).toBe(
      "refused",
    );
  });
});
