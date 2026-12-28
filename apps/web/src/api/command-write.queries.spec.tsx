import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useCommandWriteFeed } from "~/api/command-write.queries";
import { orpc } from "~/lib/host";

const host = vi.hoisted(() => ({
  stub: () => Promise.resolve({}),
  emptyModules: [
    "checkpoint",
    "taskPanel",
    "session",
    "flow",
    "script",
    "variant",
    "document",
    "team",
  ],
  send: null as ((modules: string[]) => void) | null,
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  async function* writes(signal: AbortSignal | undefined) {
    const left = new Promise<null>((resolve) => {
      signal?.addEventListener("abort", () => {
        resolve(null);
      });
    });
    for (;;) {
      const sent = new Promise<string[]>((resolve) => {
        host.send = resolve;
      });
      const modules = await Promise.race([sent, left]);
      if (modules === null) {
        return;
      }
      yield { modules };
    }
  }
  const client = {
    ...Object.fromEntries(host.emptyModules.map((name) => [name, {}])),
    comment: { listUnread: host.stub },
    task: { list: host.stub },
    preference: { get: host.stub },
    system: {
      watchCommandWrites: (
        _input: unknown,
        options: { signal?: AbortSignal },
      ) => Promise.resolve(writes(options.signal)),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

const COMMENTS = orpc.comment.listUnread.key();
const TASKS = orpc.task.list.key();
const PREFERENCES = orpc.preference.get.key();

let queryClient: QueryClient;

function isStale(queryKey: readonly unknown[]): boolean {
  return queryClient.getQueryState(queryKey)?.isInvalidated === true;
}

beforeEach(() => {
  host.send = null;
  queryClient = new QueryClient();
  for (const key of [COMMENTS, TASKS, PREFERENCES]) {
    queryClient.setQueryData(key, {});
  }
});

async function commandWrites(modules: string[]): Promise<void> {
  renderHook(useCommandWriteFeed, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  await vi.waitFor(() => {
    if (host.send === null) {
      throw new Error("nobody follows the writes yet");
    }
  });
  host.send?.(modules);
}

it("reads again only what a command wrote", async () => {
  await commandWrites(["comment"]);

  await waitFor(() => {
    expect(isStale(COMMENTS)).toBe(true);
  });
  expect(isStale(TASKS)).toBe(false);
  expect(isStale(PREFERENCES)).toBe(false);
});

it("leaves the settings alone when a worktree took the code of a run", async () => {
  await commandWrites(["checkpoint"]);

  await waitFor(() => {
    expect(isStale(TASKS)).toBe(true);
  });
  expect(isStale(PREFERENCES)).toBe(false);
});

it("reads everything again after a write it has no list for", async () => {
  await commandWrites(["preference"]);

  await waitFor(() => {
    expect(isStale(PREFERENCES)).toBe(true);
  });
  expect(isStale(TASKS)).toBe(true);
});

it("waits for a change of the page that is still in flight", async () => {
  const change = Promise.withResolvers<null>();
  const changing = queryClient
    .getMutationCache()
    .build(queryClient, { mutationFn: () => change.promise })
    .execute(undefined);
  await commandWrites(["task"]);
  await new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
  expect(isStale(TASKS)).toBe(false);

  change.resolve(null);
  await changing;

  await waitFor(() => {
    expect(isStale(TASKS)).toBe(true);
  });
});
