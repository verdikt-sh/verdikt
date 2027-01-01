import type { DeviceStorageChange } from "@repo/sdk";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { NORTHWIND_ID } from "~/__tests__/server-state";
import { useDeviceStorageFeed } from "~/api/device-storage-feed.queries";
import { useStorageMeasure } from "~/hooks/use-storage-measure";
import { orpc } from "~/lib/host";

const host = vi.hoisted(() => ({
  reads: vi.fn<(name: string) => void>(),
  tell: (_change: unknown): void => undefined,
  overview: vi.fn<() => Promise<unknown>>(),
}));

const readNamed = vi.hoisted(() => (name: string) => () => {
  host.reads(name);
  return Promise.resolve({ name });
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    deviceStorage: {
      watchChanges: async function* () {
        for (;;) {
          yield await new Promise((resolve) => {
            host.tell = resolve;
          });
        }
      } as never,
      setSendRule: () => new Promise(() => undefined),
      sendRules: readNamed("rules") as never,
      sendCoverage: readNamed("coverage") as never,
      previewCustomRules: readNamed("rule matches") as never,
      measure: readNamed("measure") as never,
      overview: (() => {
        host.reads("overview");
        return host.overview();
      }) as never,
    },
    server: { listSignedOut: readNamed("signed out") as never },
    insights: {
      storage: readNamed("server") as never,
      storagePolicies: readNamed("policies") as never,
    },
  });
});

const INPUT = { orgId: NORTHWIND_ID };

const NONE: DeviceStorageChange["versions"] = {
  overview: 0,
  items: 0,
  choices: 0,
  rules: 0,
  removals: 0,
  moves: 0,
};

function tell(versions: Partial<DeviceStorageChange["versions"]>) {
  return act(async () => {
    host.tell({ version: 1, versions: { ...NONE, ...versions } });
    await Promise.resolve();
  });
}

function follow() {
  const client = new QueryClient();
  return renderHook(
    () => {
      useDeviceStorageFeed();
      useQuery(orpc.deviceStorage.sendRules.queryOptions({ input: INPUT }));
      useQuery(orpc.deviceStorage.sendCoverage.queryOptions({ input: INPUT }));
      useQuery(orpc.insights.storagePolicies.queryOptions({ input: INPUT }));
      useQuery(
        orpc.insights.storage.queryOptions({
          input: { ...INPUT, period: "30d" },
        }),
      );
      return useMutation(orpc.deviceStorage.setSendRule.mutationOptions());
    },
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
}

beforeEach(() => {
  host.reads.mockReset();
  host.overview.mockReset();
  host.overview.mockResolvedValue({});
});

it("reads the server storage and who sends what again when the rules change", async () => {
  follow();
  await waitFor(() => {
    expect(host.reads).toHaveBeenCalledTimes(4);
  });
  await tell({});
  host.reads.mockReset();

  await tell({ rules: 1 });

  await waitFor(() => {
    expect(host.reads.mock.calls.flat().toSorted()).toEqual([
      "coverage",
      "policies",
      "rules",
      "server",
    ]);
  });
});

it("reads what a rule of the user matches again once files are gone", async () => {
  const client = new QueryClient();
  renderHook(
    () => {
      useDeviceStorageFeed();
      useQuery(
        orpc.deviceStorage.previewCustomRules.queryOptions({
          input: {
            rules: [
              {
                pattern: "node_modules",
                scope: "all",
                action: { type: "remove", unusedDays: 7 },
              },
            ],
          },
        }),
      );
    },
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() => {
    expect(host.reads).toHaveBeenCalledTimes(1);
  });
  await tell({});

  await tell({ items: 1 });

  await waitFor(() => {
    expect(host.reads).toHaveBeenCalledTimes(2);
  });
});

it("leaves alone the rules being written", async () => {
  const { result } = follow();
  await waitFor(() => {
    expect(host.reads).toHaveBeenCalledTimes(4);
  });
  await tell({});
  host.reads.mockReset();

  act(() => {
    result.current.mutate({
      ...INPUT,
      kind: "costs",
      rule: "never",
      revision: 1,
    });
  });
  await tell({ rules: 1 });

  await waitFor(() => {
    expect(host.reads).toHaveBeenCalledWith("server");
  });
  expect(host.reads).not.toHaveBeenCalledWith("rules");
});

function openStorage() {
  const client = new QueryClient();
  return renderHook(
    () => {
      useDeviceStorageFeed();
      useStorageMeasure();
      useQuery(orpc.deviceStorage.overview.queryOptions());
    },
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
}

function readsOf(name: string): number {
  return host.reads.mock.calls.filter(([read]) => read === name).length;
}

it("never starts a measure because something changed, only when opened or come back to", async () => {
  openStorage();
  await waitFor(() => {
    expect(readsOf("measure")).toBe(1);
  });
  await tell({});

  for (const version of [1, 2, 3]) {
    await tell({
      overview: version,
      items: version,
      choices: version,
      rules: version,
      removals: version,
      moves: version,
    });
  }
  await waitFor(() => {
    expect(readsOf("overview")).toBeGreaterThan(1);
  });
  expect(readsOf("measure")).toBe(1);

  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(readsOf("measure")).toBe(2);
});

it("reads once more, however many changes came while it was reading", async () => {
  openStorage();
  await waitFor(() => {
    expect(readsOf("overview")).toBe(1);
  });
  await tell({});
  const slow = Promise.withResolvers<unknown>();
  host.overview.mockReturnValueOnce(slow.promise);

  for (const overview of [1, 2, 3, 4, 5]) {
    await tell({ overview });
  }
  expect(readsOf("overview")).toBe(2);
  slow.resolve({});

  await waitFor(() => {
    expect(readsOf("overview")).toBe(3);
  });
  await tell({ overview: 5 });
  expect(readsOf("overview")).toBe(3);
});

it("reads again what changed between its first reading and the first news", async () => {
  openStorage();
  await waitFor(() => {
    expect(readsOf("overview")).toBe(1);
  });

  const readAt = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(readAt + 1000);
  onTestFinished(() => {
    clock.mockRestore();
  });
  await tell({ overview: 1 });

  await waitFor(() => {
    expect(readsOf("overview")).toBe(2);
  });
});

it("reads the organizations signed out of again when a session ends or starts", async () => {
  const client = new QueryClient();
  renderHook(
    () => {
      useDeviceStorageFeed();
      useQuery(orpc.server.listSignedOut.queryOptions());
    },
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() => {
    expect(readsOf("signed out")).toBe(1);
  });
  await tell({});

  await tell({ moves: 1 });

  await waitFor(() => {
    expect(readsOf("signed out")).toBe(2);
  });
});
