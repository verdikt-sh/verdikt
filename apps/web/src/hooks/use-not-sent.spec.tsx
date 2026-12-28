import type { SyncUnsent } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { NORTHWIND_ID } from "~/__tests__/server-state";
import { NotSentLineContainer } from "~/features/settings/not-sent-line.container";
import { useNotSent } from "~/hooks/use-not-sent";
import { serverQuery, syncStatusQuery } from "~/lib/host-queries";

const OTHER_ID = "0193f5a0-7c1e-7a00-8000-0000000000b2";

const FAILED: SyncUnsent = {
  count: 3,
  waiting: 0,
  version: 1,
  trouble: false,
};

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    server: { get: () => new Promise(() => undefined) },
    sync: { status: () => new Promise(() => undefined) },
  }),
);

function wrapperOf({
  shown,
  statusOf,
}: {
  shown: string | null;
  statusOf: string | null | undefined;
}) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(serverQuery().queryKey, { connections: [], shown });
  if (statusOf !== undefined) {
    queryClient.setQueryData(syncStatusQuery().queryKey, {
      orgId: statusOf,
      status: { state: "synced" },
      unsent: FAILED,
      unsentElsewhere: [],
      live: true,
      restored: null,
      pulled: 0,
      next: 1,
    });
  }
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

it("counts what is not sent of the organisation the status is of", () => {
  const { result } = renderHook(() => useNotSent(), {
    wrapper: wrapperOf({ shown: NORTHWIND_ID, statusOf: NORTHWIND_ID }),
  });

  expect(result.current).toMatchObject({ count: 3, waiting: 0 });
});

it.each([
  ["missing", undefined],
  ["of another organisation", OTHER_ID],
  ["still of Personal", null],
])(
  "knows nothing while the status is %s, and the settings say nothing",
  (_, statusOf) => {
    const wrapper = wrapperOf({ shown: NORTHWIND_ID, statusOf });

    const { result } = renderHook(() => useNotSent(), { wrapper });
    render(<NotSentLineContainer />, { wrapper });

    expect(result.current).toBeNull();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  },
);

it("counts nothing for Personal, whatever the status is of", () => {
  const { result } = renderHook(() => useNotSent(), {
    wrapper: wrapperOf({ shown: null, statusOf: NORTHWIND_ID }),
  });

  expect(result.current).toMatchObject({ count: 0, waiting: 0 });
});
